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
import { col, fn } from 'sequelize';

const router = Router();
const controller = new ReportController();

const downloadDate = (range: ReturnType<typeof parseDateRange>) => range.to || range.from || 'todos';

const accessChart = (counts: Array<{ eventType: string; count: string | number }>) => ({
  title: 'Ingresos y egresos',
  points: ['INGRESO', 'EGRESO'].map((eventType) => {
    const value = Number(counts.find((row) => row.eventType === eventType)?.count ?? 0);
    return { label: eventType === 'INGRESO' ? 'Ingresos' : 'Egresos', value, formattedValue: String(value) };
  }),
});

const supportChart = (counts: Array<{ action: string; count: string | number }>) => ({
  title: 'Actividad registrada por tipo',
  points: counts.map((row) => {
    const value = Number(row.count);
    return { label: row.action, value, formattedValue: String(value) };
  }),
});

router.get('/auditoria/pdf', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId, localId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const events = await AuditEvent.findAll({
      where: { companyId, ...(localId ? { localId } : {}), ...timestampDateWhere(dateRange, 'createdAt') },
      order: [['createdAt', 'DESC']],
      limit: 10000,
    });
    const counts = await AuditEvent.findAll({
      attributes: ['eventType', [fn('COUNT', col('id')), 'count']],
      where: { companyId, ...(localId ? { localId } : {}), ...timestampDateWhere(dateRange, 'createdAt') },
      group: ['eventType'],
      raw: true,
    }) as unknown as Array<{ eventType: string; count: string | number }>;
    ReportExportService.sendPdf(res, {
      title: 'Auditoría de accesos',
      description: dateRange.error || 'Ingresos y egresos de las cuentas de esta empresa.',
      headers: ['Fecha', 'Usuario', 'Evento'],
      chart: accessChart(counts),
      rows: events.map((event) => [
        new Date(event.createdAt).toLocaleString('es-AR'),
        event.userName,
        event.eventType === 'INGRESO' ? 'Ingreso' : 'Egreso',
      ]),
    }, dateRange, `gastrocloud-auditoria-${downloadDate(dateRange)}`);
  } catch (error) { next(error); }
});

router.get('/soporte/pdf', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const activities = await SupportActivity.findAll({
      where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 10000,
    });
    const counts = await SupportActivity.findAll({
      attributes: ['action', [fn('COUNT', col('id')), 'count']],
      where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') },
      group: ['action'],
      raw: true,
    }) as unknown as Array<{ action: string; count: string | number }>;
    ReportExportService.sendPdf(res, {
      title: 'Actividad de soporte',
      description: dateRange.error || 'Registro de actividad de soporte de la empresa.',
      headers: ['Fecha', 'Usuario', 'Tipo', 'Acción', 'Método', 'Ruta'],
      chart: supportChart(counts),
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
    const counts = await AuditEvent.findAll({ attributes: ['eventType', [fn('COUNT', col('id')), 'count']], where: { companyId, ...(localId ? { localId } : {}), ...timestampDateWhere(dateRange, 'createdAt') }, group: ['eventType'], raw: true }) as unknown as Array<{ eventType: string; count: string | number }>;
    res.render('reportes/auditoria', { user: req.session.user, events: result.rows, page, hasNext: page * pageSize < result.count, dateRange, chart: accessChart(counts) });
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
    const counts = await SupportActivity.findAll({ attributes: ['action', [fn('COUNT', col('id')), 'count']], where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') }, group: ['action'], raw: true }) as unknown as Array<{ action: string; count: string | number }>;
    res.render('reportes/soporte', {
      user: req.session.user,
      activities: result.rows,
      page,
      hasNext: page * pageSize < result.count,
      dateRange,
      chart: supportChart(counts),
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
