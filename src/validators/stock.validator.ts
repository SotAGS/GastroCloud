import { body, param } from 'express-validator';

export const stockMinimumValidator = [
  param('id').isUUID().withMessage('El producto seleccionado no es válido.'),
  body('minimumQuantity')
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El mínimo debe ser igual o mayor que cero, con hasta tres decimales.')
    .toFloat(),
];
