import { body } from 'express-validator';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

export const createUserValidator = [
  body('fullName').trim().notEmpty().withMessage('Nombre completo es obligatorio.'),
  body('username')
    .trim()
    .notEmpty()
    .withMessage('Usuario es obligatorio.')
    .matches(USERNAME_PATTERN)
    .withMessage('Usuario solo puede contener letras, numeros, punto, guion y guion bajo.'),
  body('email').trim().isEmail().withMessage('Email invalido.').normalizeEmail(),
  body('recoveryEmail').trim().isLength({ max: 120 }).isEmail().withMessage('Correo de recuperación inválido.')
    .custom((value, { req }) => value.toLowerCase() !== String(req.body.email).toLowerCase())
    .withMessage('El correo de recuperación debe ser distinto del correo principal.'),
  body('password').notEmpty().withMessage('Contrasena es obligatoria.'),
  body('roleId').trim().notEmpty().withMessage('Rol es obligatorio.'),
  body('companyId').optional({ values: 'falsy' }).trim().notEmpty().withMessage('Empresa invalida.'),
  body('localId').optional({ values: 'falsy' }).trim().notEmpty().withMessage('Local invalido.'),
  body('isActive').optional().isIn(['on']).withMessage('Estado invalido.'),
];

export const updateUserValidator = [
  body('fullName').trim().notEmpty().withMessage('Nombre completo es obligatorio.'),
  body('username')
    .trim()
    .notEmpty()
    .withMessage('Usuario es obligatorio.')
    .matches(USERNAME_PATTERN)
    .withMessage('Usuario solo puede contener letras, numeros, punto, guion y guion bajo.'),
  body('email').trim().isEmail().withMessage('Email invalido.').normalizeEmail(),
  body('recoveryEmail').optional({ values: 'falsy' }).trim().isLength({ max: 120 }).isEmail().withMessage('Correo de recuperación inválido.')
    .custom((value, { req }) => value.toLowerCase() !== String(req.body.email).toLowerCase())
    .withMessage('El correo de recuperación debe ser distinto del correo principal.'),
  body('password').optional({ values: 'falsy' }).isString().withMessage('Contrasena invalida.'),
  body('roleId').trim().notEmpty().withMessage('Rol es obligatorio.'),
  body('localId').isUUID().withMessage('Sucursal invalida.'),
  body('isActive').optional().isIn(['on']).withMessage('Estado invalido.'),
];

export const updateUserSecurityValidator = [
  body('roleId').trim().notEmpty().withMessage('Rol es obligatorio.'),
  body('isActive').optional().isIn(['on']).withMessage('Estado invalido.'),
];

export const createRoleValidator = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Nombre del rol es obligatorio.')
    .isLength({ min: 3, max: 30 })
    .withMessage('Nombre del rol debe tener entre 3 y 30 caracteres.'),
  body('description').optional({ values: 'falsy' }).trim().isLength({ max: 150 }),
];

export const updateRoleValidator = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Nombre del rol es obligatorio.')
    .isLength({ min: 3, max: 30 })
    .withMessage('Nombre del rol debe tener entre 3 y 30 caracteres.'),
  body('description').optional({ values: 'falsy' }).trim().isLength({ max: 150 }),
];

export const updateRolePermissionsValidator = [
  body('permissions')
    .optional()
    .custom((value) => Array.isArray(value) || typeof value === 'string')
    .withMessage('Permisos invalidos.'),
];
