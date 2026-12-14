import { Router } from 'express';
import { UserRole } from '../enums/user-role.enum';
import { requireAuth } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/role.middleware';
import { HttpError } from '../utils/http-error.util';
import { hasSameOrigin } from '../utils/request-origin.util';
import { requireCompanyAdministrator } from '../services/company-administrator.service';
import { getEffectiveSubscriptionPlan } from '../services/account-policy.service';
import { SubscriptionReviewService } from '../services/subscription-review.service';

const router = Router();
const subscriptionReviewService = new SubscriptionReviewService();

router.use(requireAuth, requireRole(UserRole.ADMIN));

router.get('/', async (req, res, next) => {
  try {
    const actor = await requireCompanyAdministrator(req.session.user);
    const company = actor.company;
    const requests = await subscriptionReviewService.listCompanyRequests(actor.companyId!);
    res.render('planes/index', {
      user: req.session.user,
      premiumExpiresAt: company.premiumExpiresAt,
      activePlan: getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt),
      requested: req.query.requested === '1',
      requests,
    });
  } catch (error) {
    next(error);
  }
});

router.post('/solicitar-premium', async (req, res, next) => {
  try {
    if (!hasSameOrigin(req)) throw new HttpError(403, 'La solicitud no tiene un origen válido.');
    await subscriptionReviewService.requestPremium(req.session.user!);
    res.redirect('/planes?requested=1');
  } catch (error) {
    next(error);
  }
});

export default router;
