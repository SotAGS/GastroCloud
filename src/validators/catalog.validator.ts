import { body, param } from 'express-validator';
import { ProductType } from '../enums/product-type.enum';

export const catalogIdValidator = [param('id').isUUID().withMessage('Identificador invalido.')];
export const activeStateValidator = [
  body('isActive').isIn(['true', 'false']).withMessage('Estado de activación invalido.'),
];

export const categoryValidator = [
  body('localId').isUUID().withMessage('Sucursal invalida.'),
  body('name').trim().notEmpty().isLength({ max: 80 }).withMessage('El nombre es obligatorio (máximo 80 caracteres).'),
];

export const productValidator = [
  body('localId').isUUID().withMessage('Sucursal invalida.'),
  body('categoryId').if((_, { req }) => req.body.productType === ProductType.RAW_MATERIAL).isUUID().withMessage('Categoría invalida.'),
  body('supplierId').if((_, { req }) => req.body.productType === ProductType.RAW_MATERIAL).isUUID().withMessage('Selecciona un proveedor existente.'),
  body('productType').isIn(Object.values(ProductType)).withMessage('Selecciona si es producto o materia prima.'),
  body('name').trim().notEmpty().isLength({ max: 120 }).withMessage('El nombre es obligatorio (máximo 120 caracteres).'),
  body('sku').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('description').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
  body('unit').isIn(['unidad', 'peso', 'volumen']).withMessage('Selecciona Unidad, Peso o Volumen.'),
  body('salePrice').isDecimal({ decimal_digits: '0,2' }).isFloat({ min: 0 }).withMessage('Precio invalido.').toFloat(),
  body('initialQuantity')
    .optional({ values: 'falsy' })
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El stock inicial no puede ser negativo.')
    .toFloat(),
  body('minimumQuantity')
    .optional({ values: 'falsy' })
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El stock mínimo debe ser mayor o igual a cero.')
    .toFloat(),
  body('currentQuantity')
    .optional({ values: 'falsy' })
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El stock no puede ser negativo.')
    .toFloat(),
  body('recipeItems').custom((value, { req }) => {
    if (req.body.productType !== ProductType.PRODUCT || req.body.noAdditionalIngredients === 'on') return true;
    const items = value === undefined ? [] : Array.isArray(value) ? value : [value];
    if (!items.length) throw new Error('Agrega al menos una materia prima o marca que no necesita materias primas adicionales.');
    for (const item of items) {
      if (!item?.ingredientProductId || !/^[0-9a-f-]{36}$/i.test(String(item.ingredientProductId))) throw new Error('Selecciona una materia prima en cada renglón.');
      if (!/^(?:\d+)(?:\.\d{1,3})?$/.test(String(item.quantity)) || Number(item.quantity) <= 0) throw new Error('Indica una cantidad mayor que cero, con hasta tres decimales.');
    }
    return true;
  }),
];

export const rawMaterialValidator = [
  body('localId').isUUID().withMessage('Sucursal invalida.'),
  body('supplierId').isUUID().withMessage('Selecciona un proveedor existente.'),
  body('name').trim().notEmpty().isLength({ max: 120 }).withMessage('El nombre es obligatorio (máximo 120 caracteres).'),
  body('sku').optional({ values: 'falsy' }).trim().isLength({ max: 40 }),
  body('description').optional({ values: 'falsy' }).trim().isLength({ max: 300 }),
  body('unit').isIn(['unidad', 'peso', 'volumen']).withMessage('Selecciona Unidad, Peso o Volumen.'),
  body('initialQuantity')
    .optional({ values: 'falsy' })
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El stock inicial no puede ser negativo.')
    .toFloat(),
  body('minimumQuantity')
    .optional({ values: 'falsy' })
    .isDecimal({ decimal_digits: '0,3' })
    .isFloat({ min: 0 })
    .withMessage('El stock mínimo debe ser mayor o igual a cero.')
    .toFloat(),
];

export const saleProductValidator = [
  ...productValidator,
  body('productType').custom((value) => {
    if (value !== ProductType.PRODUCT) throw new Error('Este formulario solo permite crear productos para vender.');
    return true;
  }),
];

export const recipeIngredientValidator = [
  body('ingredientProductId').isUUID().withMessage('Selecciona una materia prima.'),
  body('quantity').isDecimal({ decimal_digits: '0,3' }).isFloat({ gt: 0 }).withMessage('Indica una cantidad mayor que cero, con hasta tres decimales.').toFloat(),
];
export const recipeIngredientIdValidator = [param('ingredientId').isUUID().withMessage('Identificador de materia prima inválido.')];

export const supplierValidator = [
  body('businessName').trim().notEmpty().isLength({ max: 150 }).withMessage('El nombre es obligatorio.'),
  body('taxId').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  body('email').optional({ values: 'falsy' }).trim().isEmail().withMessage('Email invalido.'),
  body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
  body('address').optional({ values: 'falsy' }).trim().isLength({ max: 200 }),
];
