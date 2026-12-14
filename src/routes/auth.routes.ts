import { NextFunction, Request, Response, Router } from 'express';
import { AuthController } from '../controllers/auth.controller';
import { loginValidator, registerValidator } from '../validators/auth.validator';
import { handleValidation } from '../middlewares/validation.middleware';
import { rateLimit } from 'express-rate-limit';
import { PasswordRecoveryService } from '../services/password-recovery.service';
import { HttpError } from '../utils/http-error.util';
import { body, validationResult } from 'express-validator';

const router = Router();
const authController = new AuthController();
const passwordRecovery = new PasswordRecoveryService();
const recoveryLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Demasiadas solicitudes. Intenta nuevamente más tarde.',
});
const resetLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: 'Demasiadas solicitudes. Intenta nuevamente más tarde.',
});
const recoveryHeaders = (_req: Request, res: Response, next: NextFunction) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
};

router.get('/login', (req, res) => authController.showLogin(req, res));
router.get('/register', (req, res) => authController.showRegister(req, res));
router.get('/recuperar', recoveryHeaders, (_req, res) => res.render('auth/recovery', { mode: 'request', error: null, token: '' }));
router.post('/recuperar', recoveryHeaders, recoveryLimit,
  body('email').trim().isEmail().normalizeEmail().isLength({ max: 120 }),
  body('recoveryEmail').trim().isEmail().normalizeEmail().isLength({ max: 120 }),
  async (req, res, next) => {
    try {
      if (!validationResult(req).isEmpty()) throw new HttpError(400, 'Ingresa un correo principal y un correo de recuperación válidos.');
      await passwordRecovery.request(String(req.body.email), String(req.body.recoveryEmail));
      res.render('auth/recovery', { mode: 'sent', error: null, token: '' });
    } catch (error) {
      next(error);
    }
  },
);
router.get('/restablecer', recoveryHeaders, (_req, res) => res.render('auth/recovery', { mode: 'reset', error: null, token: '' }));
router.post('/restablecer', recoveryHeaders, resetLimit, async (req, res, next) => {
  const token = typeof req.body.token === 'string' ? req.body.token : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  try {
    if (password !== req.body.confirmPassword) throw new HttpError(400, 'Las contraseñas no coinciden.');
    await passwordRecovery.reset(token, password);
    res.redirect('/auth/login?reason=recovered');
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 400) {
      res.status(400).render('auth/recovery', { mode: 'reset', error: error.message, token });
      return;
    }
    next(error);
  }
});
router.post('/login', loginValidator, handleValidation, (req: Request, res: Response, next: NextFunction) =>
	authController.login(req, res, next),
);
router.post('/register', registerValidator, handleValidation, (req: Request, res: Response, next: NextFunction) =>
	authController.register(req, res, next),
);
router.post('/logout', (req, res, next) => authController.logout(req, res, next));

export default router;
