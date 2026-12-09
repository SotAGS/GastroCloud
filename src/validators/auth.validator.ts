import { body } from 'express-validator';

export const loginValidator = [
  body('usernameOrEmail').trim().notEmpty().withMessage('Usuario o email es obligatorio.'),
  body('password').notEmpty().withMessage('Contrasena es obligatoria.'),
];

export const registerValidator = [
  body('companyName').trim().notEmpty().withMessage('El nombre de la empresa es obligatorio.'),
  body('localName').trim().notEmpty().withMessage('El nombre de la sucursal es obligatorio.'),
  body('email').trim().isEmail().withMessage('El correo es invalido.').normalizeEmail(),
  body('recoveryEmail').trim().isLength({ max: 120 }).isEmail().withMessage('El correo de recuperación es inválido.')
    .custom((value, { req }) => value.toLowerCase() !== String(req.body.email).toLowerCase())
    .withMessage('El correo de recuperación debe ser distinto del correo principal.'),
  body('password').notEmpty().withMessage('La contraseña es obligatoria.'),
];