import { Router } from 'express';
import bcrypt from 'bcrypt';
import { body, param, validationResult } from 'express-validator';
import { sequelize } from '../config/database.config';
import { UserRole } from '../enums/user-role.enum';
import { requireAuth } from '../middlewares/auth.middleware';
import { Company, Role, SupportAccount, SupportActivity, User } from '../models';
import { HttpError } from '../utils/http-error.util';
import { Op } from 'sequelize';
import { SupportCompanyService } from '../services/support-company.service';
import { SubscriptionReviewService } from '../services/subscription-review.service';

const router = Router();
const supportCompanyService = new SupportCompanyService();
const subscriptionReviewService = new SubscriptionReviewService();

router.use(requireAuth, (req, _res, next) => {
  if (!req.session.support || !req.session.user) {
    next(new HttpError(403, 'Acceso reservado a soporte de GastroCloud.'));
    return;
  }
  next();
});

router.get('/cambiar-clave', (req, res) => {
  res.render('soporte/cambiar-clave', { user: req.session.user });
});

router.post('/cambiar-clave', async (req, res, next) => {
  try {
    const currentPassword = String(req.body.currentPassword ?? '');
    const password = String(req.body.password ?? '');
    if (Array.from(password).length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new HttpError(400, 'La nueva contraseña debe tener al menos 12 caracteres y no superar 72 bytes.');
    }
    const user = await User.findByPk(req.session.user!.id, { rejectOnEmpty: true });
    if (!await bcrypt.compare(currentPassword, user.passwordHash)) {
      throw new HttpError(403, 'La contraseña actual no es correcta.');
    }
    user.passwordHash = await bcrypt.hash(password, 10);
    user.resetTokenHash = null;
    user.resetExpiresAt = null;
    user.resetRequestedAt = null;
    await user.save();
    req.session.support!.mustChangePassword = false;
    req.session.save((error) => {
      if (error) next(error);
      else res.redirect('/soporte');
    });
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const support = req.session.support!;
    if (support.targetCompanyId) {
      res.redirect('/dashboard');
      return;
    }
    const companies = await supportCompanyService.listCompanies(support.homeCompanyId);
    const accounts = support.canManageSupport
      ? await SupportAccount.findAll({
          include: [{ model: User, where: { companyId: support.homeCompanyId }, required: true }],
          order: [['userId', 'ASC']],
        })
      : [];
    res.render('soporte/index', { user: req.session.user, companies, accounts, canManageSupport: support.canManageSupport,
      accountUpdated: req.query.cuenta === 'actualizada',
      companyCounts: { total: companies.length, active: companies.filter((company) => company.isActive).length, premium: companies.filter((company) => company.isActive && company.plan === 'PREMIUM').length, freemium: companies.filter((company) => company.plan === 'FREEMIUM').length },
      estimatedMonthlyAmount: companies.filter((company) => company.isActive && company.plan === 'PREMIUM').length,
    });
  } catch (error) {
    next(error);
  }
});

router.get('/empresas', async (req, res, next) => {
  try {
    const support = req.session.support!;
    if (support.targetCompanyId) { res.redirect('/dashboard'); return; }
    const sort = ['name', 'plan-asc', 'plan-desc', 'amount-asc', 'amount-desc'].includes(String(req.query.sort)) ? String(req.query.sort) : 'name';
    const companies = await supportCompanyService.listCompanies(support.homeCompanyId, sort);
    const financialReport = support.canManageSupport
      ? await supportCompanyService.getRevenueReport(support.homeCompanyId, sort)
      : null;
    const pendingSubscriptionRequests = support.canManageSupport
      ? await supportCompanyService.listPendingSubscriptionRequests()
      : [];
    res.render('soporte/empresas', {
      user: req.session.user,
      companies,
      canManageSupport: support.canManageSupport,
      financialReport,
      pendingSubscriptionRequests,
      sort,
    });
  } catch (error) { next(error); }
});

router.post('/empresas/:companyId/solicitudes/:requestId/:decision',
  param('companyId').isUUID(),
  param('requestId').isUUID(),
  param('decision').isIn(['aprobar', 'rechazar']),
  async (req, res, next) => {
    try {
      if (!validationResult(req).isEmpty()) throw new HttpError(400, 'La solicitud o la empresa no son válidas.');
      const support = req.session.support!;
      if (!support.canManageSupport || support.targetCompanyId) throw new HttpError(403, 'Solo un administrador de GC puede revisar solicitudes desde el panel de soporte.');
      await subscriptionReviewService.review(
        String(req.params?.companyId),
        String(req.params?.requestId),
        req.session.user!.id,
        req.params?.decision === 'aprobar' ? 'APPROVED' : 'REJECTED',
      );
      res.redirect('/soporte/empresas?solicitud=actualizada');
    } catch (error) { next(error); }
  },
);

router.post('/empresas/:companyId/estado', param('companyId').isUUID(), body('action').isIn(['suspender', 'reactivar']), async (req, res, next) => {
  try {
    if (!validationResult(req).isEmpty()) throw new HttpError(400, 'La empresa o la acción no son válidas.');
    const support = req.session.support!;
    if (!support.canManageSupport || support.targetCompanyId) throw new HttpError(403, 'Solo un administrador de GC puede dar de baja o reactivar empresas.');
    const isActive = req.body.action === 'reactivar';
    await supportCompanyService.setCompanyStatus(support.homeCompanyId, String(req.params?.companyId), req.session.user!.id, isActive);
    res.redirect('/soporte/empresas?estado=actualizado');
  } catch (error) { next(error); }
});

router.get('/empresas/:companyId/empleados', param('companyId').isUUID(), async (req, res, next) => {
  try {
    if (!validationResult(req).isEmpty()) throw new HttpError(400, 'Empresa inválida.');
    const support = req.session.support!;
    if (support.targetCompanyId) { res.redirect('/dashboard'); return; }
    const result = await supportCompanyService.listEmployees(support.homeCompanyId, String(req.params?.companyId));
    res.render('soporte/empleados', { user: req.session.user, ...result });
  } catch (error) { next(error); }
});

router.post('/acceder/:companyId', param('companyId').isUUID(), async (req, res, next) => {
  try {
    if (!validationResult(req).isEmpty()) {
      throw new HttpError(400, 'Empresa inválida.');
    }
    const support = req.session.support!;
    const user = req.session.user!;
    const company = await Company.findByPk(String(req.params?.companyId ?? ''));
    if (!company || company.isSupportOperator || company.id === support.homeCompanyId) {
      throw new HttpError(404, 'Empresa no disponible.');
    }
    if (support.targetCompanyId) {
      throw new HttpError(409, 'Vuelve al panel de soporte antes de cambiar de empresa.');
    }
    await SupportActivity.create({
      companyId: company.id,
      userId: user.id,
      userName: (await User.findByPk(user.id, { rejectOnEmpty: true })).username,
      actorType: support.canManageSupport ? 'ADMIN_GC' : 'SOPORTE_GC',
      method: 'POST',
      path: '/soporte/acceder',
      action: 'INGRESO',
    });
    support.targetCompanyId = company.id;
    req.session.save((error) => {
      if (error) next(error);
      else res.redirect('/dashboard');
    });
  } catch (error) {
    next(error);
  }
});

router.post('/volver', async (req, res, next) => {
  try {
    const support = req.session.support!;
    const user = req.session.user!;
    if (support.targetCompanyId) {
      await SupportActivity.create({
        companyId: support.targetCompanyId,
        userId: user.id,
        userName: (await User.findByPk(user.id, { rejectOnEmpty: true })).username,
        actorType: support.canManageSupport ? 'ADMIN_GC' : 'SOPORTE_GC',
        method: 'POST',
        path: '/soporte/volver',
        action: 'SALIDA',
      });
    }
    support.targetCompanyId = null;
    user.companyId = support.homeCompanyId;
    user.localId = support.homeLocalId;
    req.session.save((error) => {
      if (error) next(error);
      else res.redirect('/soporte');
    });
  } catch (error) {
    next(error);
  }
});

router.post(
  '/cuentas',
  body('fullName').trim().notEmpty().isLength({ max: 120 }),
  body('username').trim().matches(/^[a-zA-Z0-9._-]{1,50}$/),
  body('email').trim().isEmail().normalizeEmail().isLength({ max: 120 }),
  body('recoveryEmail').trim().isEmail().isLength({ max: 120 })
    .custom((value, { req }) => value.toLowerCase() !== String(req.body.email).toLowerCase()),
  body('password').isLength({ min: 12, max: 72 }),
  async (req, res, next) => {
    try {
      const support = req.session.support!;
      if (!support.canManageSupport || support.targetCompanyId) {
        throw new HttpError(403, 'Solo un administrador de GastroCloud puede crear cuentas de soporte.');
      }
      if (!validationResult(req).isEmpty() || Buffer.byteLength(req.body.password, 'utf8') > 72) {
        throw new HttpError(400, 'Revisa los datos. La contraseña debe tener entre 12 y 72 caracteres.');
      }
      const passwordHash = await bcrypt.hash(req.body.password, 10);
      await sequelize.transaction(async (transaction) => {
        const role = await Role.findOne({
          where: { name: UserRole.EMPLEADO, companyId: null },
          transaction,
          rejectOnEmpty: true,
        });
        const user = await User.create({
          roleId: role.id,
          companyId: support.homeCompanyId,
          localId: support.homeLocalId,
          fullName: req.body.fullName,
          username: req.body.username,
          email: req.body.email,
          recoveryEmail: req.body.recoveryEmail.toLowerCase(),
          passwordHash,
          isActive: true,
        }, { transaction });
        await SupportAccount.create({ userId: user.id, canManageSupport: false }, { transaction });
      });
      res.redirect('/soporte');
    } catch (error) {
      next(error);
    }
  },
);

router.post('/cuentas/:id',
  param('id').isUUID(),
  body('fullName').trim().notEmpty().isLength({ max: 120 }),
  body('username').trim().matches(/^[a-zA-Z0-9._-]{1,50}$/),
  body('email').trim().isEmail().normalizeEmail().isLength({ max: 120 }),
  body('recoveryEmail').trim().isEmail().normalizeEmail().isLength({ max: 120 })
    .custom((value, { req }) => value.toLowerCase() !== String(req.body.email).trim().toLowerCase()),
  body('password').optional({ values: 'falsy' }).isLength({ min: 12, max: 72 }),
  async (req, res, next) => {
    try {
      const support = req.session.support!;
      if (!support.canManageSupport || support.targetCompanyId) {
        throw new HttpError(403, 'Solo un administrador de GastroCloud puede modificar cuentas de soporte.');
      }
      if (!validationResult(req).isEmpty() || Buffer.byteLength(String(req.body.password ?? ''), 'utf8') > 72) {
        throw new HttpError(400, 'Revisa los datos. La contraseña nueva, si la cambias, debe tener al menos 12 caracteres y no superar 72 bytes.');
      }
      await sequelize.transaction(async (transaction) => {
        const account = await SupportAccount.findByPk(String(req.params?.id ?? ''), {
          include: [{ model: User, where: { companyId: support.homeCompanyId }, required: true }],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!account) throw new HttpError(404, 'Cuenta de soporte no encontrada.');
        const username = String(req.body.username).trim();
        const email = String(req.body.email).trim().toLowerCase();
        const duplicate = await User.findOne({
          where: { [Op.or]: [{ username }, { email }], id: { [Op.ne]: account.userId } },
          transaction,
        });
        if (duplicate) throw new HttpError(409, 'Ese usuario o correo ya está registrado.');
        account.user.fullName = String(req.body.fullName).trim();
        account.user.username = username;
        account.user.email = email;
        account.user.recoveryEmail = String(req.body.recoveryEmail).trim().toLowerCase();
        account.user.resetTokenHash = null;
        account.user.resetExpiresAt = null;
        account.user.resetRequestedAt = null;
        const newPassword = String(req.body.password ?? '');
        if (newPassword) {
          account.user.passwordHash = await bcrypt.hash(newPassword, 10);
        }
        account.user.authVersion = (account.user.authVersion ?? 0) + 1;
        await account.user.save({ transaction });
        const actor = await User.findOne({ where: { id: req.session.user!.id, companyId: support.homeCompanyId }, transaction });
        if (!actor) throw new HttpError(403, 'La cuenta de soporte ya no está disponible.');
        await SupportActivity.create({
          companyId: support.homeCompanyId,
          userId: actor.id,
          userName: actor.username,
          actorType: 'ADMIN_GC',
          method: 'POST',
          path: '/soporte/cuentas/editar',
          action: 'EDICION_CUENTA',
        }, { transaction });
      });
      res.redirect('/soporte?cuenta=actualizada');
    } catch (error) { next(error); }
  },
);

router.post('/cuentas/:id/recuperacion',
  param('id').isUUID(),
  body('recoveryEmail').trim().isEmail().isLength({ max: 120 }),
  async (req, res, next) => {
    try {
      const support = req.session.support!;
      if (!support.canManageSupport || support.targetCompanyId) {
        throw new HttpError(403, 'Solo un administrador de GastroCloud puede modificar cuentas de soporte.');
      }
      if (!validationResult(req).isEmpty()) throw new HttpError(400, 'Correo de recuperación inválido.');
      const account = await SupportAccount.findByPk(String(req.params?.id ?? ''), {
        include: [{ model: User, where: { companyId: support.homeCompanyId }, required: true }],
      });
      if (!account) throw new HttpError(404, 'Cuenta de soporte no encontrada.');
      const recoveryEmail = String(req.body.recoveryEmail).toLowerCase();
      if (recoveryEmail === account.user.email.toLowerCase()) {
        throw new HttpError(400, 'El correo de recuperación debe ser distinto del correo principal.');
      }
      await account.user.update({ recoveryEmail, resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null });
      res.redirect('/soporte');
    } catch (error) {
      next(error);
    }
  },
);

export default router;
