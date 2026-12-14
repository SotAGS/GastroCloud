import { NextFunction, Request, Response, Router } from 'express';
import { AIController } from '../controllers/ai.controller';
import { requireAuth, requireSubscriptionPlan } from '../middlewares/auth.middleware';
import { SubscriptionPlan } from '../enums/subscription-plan.enum';
import { requirePermission } from '../middlewares/permission.middleware';

const router = Router();
const aiController = new AIController();

router.get(
  '/chat',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  (req, res) => aiController.renderChat(req, res),
);

router.post('/venta/confirmar', requireAuth, requireSubscriptionPlan(SubscriptionPlan.PREMIUM), requirePermission('ventas:create'), (req, res, next) => aiController.confirmSale(req, res, next));
router.post('/venta/cancelar', requireAuth, requireSubscriptionPlan(SubscriptionPlan.PREMIUM), requirePermission('ventas:create'), (req, res) => aiController.cancelSale(req, res));

router.post(
  '/chat',
  requireAuth,
  requireSubscriptionPlan(SubscriptionPlan.PREMIUM),
  (req: Request, res: Response, next: NextFunction) => aiController.ask(req, res, next),
);

export default router;
