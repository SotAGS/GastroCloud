import { Router } from 'express';
import { ReportController } from '../controllers/report.controller';
import { requireAuth, requireSubscriptionPlan } from '../middlewares/auth.middleware';
import { requirePermission } from '../middlewares/permission.middleware';
import { SubscriptionPlan } from '../enums/subscription-plan.enum';
import { SupportActivity } from '../models/support-activity.model';
import { getTenantScope } from '../utils/tenant-scope.util';
import { AuditEvent } from '../models/audit-event.model';
import { parseDateRange, timestampDateWhere } from '../utils/date-range.util';

const router = Router();
const controller = new ReportController();

router.get('/auditoria', requireAuth, requirePermission('reportes:view'), async (req, res, next) => {
  try {
    const { companyId } = getTenantScope(req.session.user);
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const pageValue = String(req.query.page ?? '1');
    const page = /^[1-9]\d{0,6}$/.test(pageValue) ? Number(pageValue) : 1;
    const pageSize = 100;
    const result = await AuditEvent.findAndCountAll({ where: { companyId, ...timestampDateWhere(dateRange, 'createdAt') }, order: [['createdAt', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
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
  '/',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  requirePermission('reportes:view'),
  (req, res, next) => controller.index(req, res, next),
);

export default router;
