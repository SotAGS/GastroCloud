import { Router } from 'express';
import { Company } from '../models';
import { UserRole } from '../enums/user-role.enum';
import { requireAuth } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/role.middleware';
import { HttpError } from '../utils/http-error.util';
import { hasSameOrigin } from '../utils/request-origin.util';
import { requireCompanyAdministrator } from '../services/company-administrator.service';
import { getEffectiveSubscriptionPlan } from '../services/account-policy.service';
import { SubscriptionPlan } from '../enums/subscription-plan.enum';

const router = Router();
const DEMO_PREMIUM_DAYS = 30;

router.use(requireAuth, requireRole(UserRole.ADMIN));

router.get('/', async (req, res, next) => {
  try {
    const actor = await requireCompanyAdministrator(req.session.user);
    const company = actor.company;
    res.render('planes/index', {
      user: req.session.user,
      premiumExpiresAt: company.premiumExpiresAt,
      activePlan: getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt),
      activated: req.query.activated === '1',
    });
  } catch (error) {
    next(error);
  }
});

router.post('/activar-demo', async (req, res, next) => {
  try {
    if (!hasSameOrigin(req)) throw new HttpError(403, 'La solicitud no tiene un origen válido.');
    const actor = await requireCompanyAdministrator(req.session.user);
    const company = await Company.findOne({ where: { id: actor.companyId, isActive: true, isSupportOperator: false } });
    if (!company) throw new HttpError(404, 'Empresa no encontrada.');
    if (getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt) === SubscriptionPlan.PREMIUM) {
      throw new HttpError(409, 'La empresa ya tiene Premium activo.');
    }
    company.subscriptionPlan = SubscriptionPlan.PREMIUM;
    company.subscriptionStatus = 'ACTIVE';
    company.premiumExpiresAt = new Date(Date.now() + DEMO_PREMIUM_DAYS * 24 * 60 * 60 * 1000);
    await company.save();
    res.redirect('/planes?activated=1');
  } catch (error) {
    next(error);
  }
});

export default router;
