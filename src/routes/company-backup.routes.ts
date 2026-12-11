import { NextFunction, Request, Response, Router } from 'express';
import { UserRole } from '../enums/user-role.enum';
import { requireAuth } from '../middlewares/auth.middleware';
import { requireRole } from '../middlewares/role.middleware';
import { CompanyBackupController } from '../controllers/company-backup.controller';
import { HttpError } from '../utils/http-error.util';
import { param } from 'express-validator';
import { handleValidation } from '../middlewares/validation.middleware';

const router = Router();
const controller = new CompanyBackupController();

const requireCompanyAccount = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.session.support?.targetCompanyId) {
    next(new HttpError(403, 'El acceso de soporte no puede crear, borrar ni recuperar backups.'));
    return;
  }
  if (!req.session.user?.companyId) {
    next(new HttpError(403, 'La cuenta no está asociada a una empresa.'));
    return;
  }
  next();
};

router.use(requireAuth, requireCompanyAccount, requireRole(UserRole.ADMIN, UserRole.GERENTE));

router.get('/', (req: Request, res: Response, next: NextFunction) => controller.index(req, res, next));
router.post('/', (req: Request, res: Response, next: NextFunction) => controller.create(req, res, next));
router.post('/borrar-datos', (req: Request, res: Response, next: NextFunction) => controller.clearData(req, res, next));
router.post('/:id/recuperar', [param('id').isUUID().withMessage('Backup inválido.'), handleValidation], (req: Request, res: Response, next: NextFunction) =>
  controller.restore(req, res, next),
);

export default router;
