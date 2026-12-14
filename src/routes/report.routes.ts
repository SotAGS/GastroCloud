import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { ReportExportService } from '../services/report-export.service';
import { requireAuth, requireSubscriptionPlan } from '../middlewares/auth.middleware';
import { requirePermission } from '../middlewares/permission.middleware';
import { SubscriptionPlan } from '../enums/subscription-plan.enum';
import { SupportActivity } from '../models/support-activity.model';
import { getTenantScope } from '../utils/tenant-scope.util';
import { AuditEvent } from '../models/audit-event.model';
import { parseDateRange, timestampDateWhere } from '../utils/date-range.util';

const router = Router();
const controller = new ReportController();

const downloadDate = (range: ReturnType<typeof parseDateRange>) => range.to || range.from || 'todos';

router.get('/auditoria/pdf', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId, localId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const events = await AuditEvent.findAll({
      where: { companyId, ...(localId ? { localId } : {}), ...timestampDateWhere(dateRange, 'createdAt') },
      order: [['createdAt', 'DESC']],
      limit: 10000,
    });
    ReportExportService.sendPdf(res, {
      title: 'Auditoría de accesos',
      description: dateRange.error || 'Ingresos y egresos de las cuentas de esta empresa.',
      headers: ['Fecha', 'Usuario', 'Evento', 'Sucursal'],
      rows: events.map((event) => [
        new Date(event.createdAt).toLocaleString('es-AR'),
        event.userName,
        event.eventType === 'INGRESO' ? 'Ingreso' : 'Egreso',
        event.localId || '—',
      ]),
    }, dateRange, `gastrocloud-auditoria-${downloadDate(dateRange)}`);
  } catch (error) { next(error); }
});

router.get('/soporte/pdf', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId, localId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const activities = await SupportActivity.findAll({
      where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 10000,
    });
    ReportExportService.sendPdf(res, {
      title: 'Actividad de soporte',
      description: dateRange.error || `Registro de actividad de soporte${localId ? ' para la sucursal del usuario' : ''}.`,
      headers: ['Fecha', 'Usuario', 'Tipo', 'Acción', 'Método', 'Ruta'],
      rows: activities.map((activity) => [
        new Date(activity.createdAt).toLocaleString('es-AR'),
        activity.userName,
        activity.actorType,
        activity.action,
        activity.method,
        activity.path,
      ]),
    }, dateRange, `gastrocloud-soporte-${downloadDate(dateRange)}`);
  } catch (error) { next(error); }
});

router.get('/auditoria', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId, localId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const pageValue = String(req.query.page ?? '1');
    const page = /^[1-9]\d{0,6}$/.test(pageValue) ? Number(pageValue) : 1;
    const pageSize = 100;
    const result = await AuditEvent.findAndCountAll({ where: { companyId, ...(localId ? { localId } : {}), ...timestampDateWhere(dateRange, 'createdAt') }, order: [['createdAt', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
    res.render('reportes/auditoria', { user: req.session.user, events: result.rows, page, hasNext: page * pageSize < result.count, dateRange });
  } catch (error) { next(error); }
});

router.get('/soporte', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const pageValue = String(req.query.page ?? '1');
    const page = /^[1-9]\d{0,6}$/.test(pageValue) ? Number(pageValue) : 1;
    const pageSize = 100;
    const result = await SupportActivity.findAndCountAll({
      where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    res.render('reportes/soporte', {
      user: req.session.user,
      activities: result.rows,
      page,
      hasNext: page * pageSize < result.count,
      dateRange,
    });
  } catch (error) {
    next(error);
  }
});

router.get(
  '/:reportType/pdf',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  requirePermission('reportes:view'),
  (req, res, next) => controller.exportPdf(req, res, next),
);

router.get(
  '/:reportType',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  requirePermission('reportes:view'),
  (req, res, next) => controller.detail(req, res, next),
);

router.get(
  '/',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  requirePermission('reportes:view'),
  (req, res, next) => controller.index(req, res, next),
);

export default router;
