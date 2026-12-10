import { NextFunction, Request, Response, Router } from 'express';
import { StockController } from '../controllers/stock.controller';
import { requireAuth } from '../middlewares/auth.middleware';
import { requirePermission } from '../middlewares/permission.middleware';
import { stockMinimumValidator } from '../validators/stock.validator';
import { handleValidation } from '../middlewares/validation.middleware';

const router = Router();
const stockController = new StockController();

router.get('/', requireAuth, requirePermission('stock:view'), (req, res, next) => stockController.list(req, res, next));
router.post(
  '/:id/minimo',
  requireAuth,
  requirePermission('stock:manage-minimum'),
  stockMinimumValidator,
  handleValidation,
  (req: Request, res: Response, next: NextFunction) => stockController.updateMinimum(req, res, next),
);

export default router;
