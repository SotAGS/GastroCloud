const test = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { CatalogService } = require('../dist/services/catalog.service.js');
const { CatalogController } = require('../dist/controllers/catalog.controller.js');
const { productValidator } = require('../dist/validators/catalog.validator.js');
const { ProductRepository } = require('../dist/repositories/product.repository.js');
const { Product, Category, Local, Stock, Supplier, ProductRecipeItem } = require('../dist/models/index.js');
const { sequelize } = require('../dist/config/database.config.js');
const { formatProductQuantity, formatProductUnit, formatQuantityInput } = require('../dist/utils/quantity-format.util.js');
const ejs = require('ejs');
const path = require('node:path');
const { validationResult } = require('express-validator');

const user = { id: 'user', companyId: 'company', localId: 'branch-b', role: 'GERENTE' };

test('el catálogo es de la empresa y muestra solo el stock de la sucursal del usuario', async () => {
  const original = Product.findAll;
  try {
    let query;
    Product.findAll = async (options) => { query = options; return []; };
    await new CatalogService().listProducts(user);
    assert.equal(query.where.companyId, 'company');
    assert.equal(query.where.localId[Op.not], null);
    assert.equal(query.include.find((item) => item.association === 'stocks').where.localId, 'branch-b');
  } finally {
    Product.findAll = original;
  }
});

test('el producto queda asociado a un proveedor y conserva el stock en la sucursal elegida', async () => {
  const originals = [Local.findOne, Category.findOne, Product.findOne, Product.create, Stock.create, Supplier.findOne, ProductRecipeItem.count, sequelize.transaction];
  try {
    Local.findOne = async () => ({ id: 'branch-b' });
    Category.findOne = async () => ({ id: 'category-from-branch-a' });
    Supplier.findOne = async () => ({ id: 'supplier' });
    ProductRecipeItem.count = async () => 0;
    const checks = [];
    Product.findOne = async (options) => { checks.push(options.where); return null; };
    let productValues;
    Product.create = async (values) => { productValues = values; return { id: 'product' }; };
    let stockValues;
    Stock.create = async (values) => { stockValues = values; return {}; };
    sequelize.transaction = async (callback) => callback({});
    await new CatalogService().createProduct(user, {
      localId: 'branch-b', categoryId: 'category-from-branch-a', supplierId: 'supplier', productType: 'PRODUCT', name: 'Cafe',
      sku: '123', unit: 'unidad', salePrice: 10, initialQuantity: 0, minimumQuantity: 4,
    });
    assert.equal(productValues.companyId, 'company');
    assert.equal(productValues.categoryId, 'category-from-branch-a');
    assert.equal(productValues.supplierId, 'supplier');
    assert.equal(stockValues.localId, 'branch-b');
    assert.equal(stockValues.minimumQuantity, 4);
    assert.ok(checks.every((where) => where.companyId === 'company' && where.localId[Op.not] === null));
  } finally {
    [Local.findOne, Category.findOne, Product.findOne, Product.create, Stock.create, Supplier.findOne, ProductRecipeItem.count, sequelize.transaction] = originals;
  }
});

test('el alta guarda las materias primas elegidas para cada producto de venta', async () => {
  const originals = [
    Local.findOne, Category.findOne, Supplier.findOne, Product.findOne, Product.findAll, Product.create,
    ProductRecipeItem.count, ProductRecipeItem.destroy, ProductRecipeItem.bulkCreate, Stock.create, sequelize.transaction,
  ];
  try {
    Local.findOne = async () => ({ id: 'branch-b' });
    Category.findOne = async () => ({ id: 'category' });
    Supplier.findOne = async () => ({ id: 'supplier' });
    Product.findOne = async () => null;
    Product.findAll = async () => [{ id: 'raw-flour' }];
    Product.create = async () => ({ id: 'finished-product' });
    ProductRecipeItem.count = async () => 0;
    ProductRecipeItem.destroy = async () => 0;
    let recipeRows;
    ProductRecipeItem.bulkCreate = async (rows) => { recipeRows = rows; };
    Stock.create = async () => ({});
    sequelize.transaction = async (callback) => callback({});

    await new CatalogService().createProduct(user, {
      localId: 'branch-b', categoryId: 'category', supplierId: 'supplier', productType: 'PRODUCT',
      name: 'Panificado', unit: 'unidad', salePrice: 100, initialQuantity: 0,
      recipeItems: [{ ingredientProductId: 'raw-flour', quantity: 0.15 }],
    });

    assert.deepEqual(recipeRows, [{
      companyId: 'company', productId: 'finished-product', ingredientProductId: 'raw-flour', quantity: 0.15,
    }]);
  } finally {
    [
      Local.findOne, Category.findOne, Supplier.findOne, Product.findOne, Product.findAll, Product.create,
      ProductRecipeItem.count, ProductRecipeItem.destroy, ProductRecipeItem.bulkCreate, Stock.create, sequelize.transaction,
    ] = originals;
  }
});

test('el alta de un insumo asigna la categoría Insumos sin pedirla en el formulario', async () => {
  const originals = [Local.findOne, Category.findOrCreate, Supplier.findOne, Product.findOne, Product.create, ProductRecipeItem.count, ProductRecipeItem.destroy, Stock.create, sequelize.transaction];
  try {
    Local.findOne = async () => ({ id: 'branch-b' });
    Category.findOrCreate = async (options) => {
      assert.equal(options.where.nameNormalized, 'INSUMOS');
      return [{ id: 'automatic-insumos-category', isActive: true, getDataValue: () => null }, true];
    };
    Supplier.findOne = async () => ({ id: 'supplier' });
    Product.findOne = async () => null;
    let productValues;
    Product.create = async (values) => { productValues = values; return { id: 'raw-flour' }; };
    ProductRecipeItem.count = async () => 0;
    ProductRecipeItem.destroy = async () => 0;
    Stock.create = async () => ({});
    sequelize.transaction = async (callback) => callback({});

    await new CatalogService().createProduct(user, {
      localId: 'branch-b', categoryId: '', supplierId: 'supplier', productType: 'RAW_MATERIAL',
      name: 'Harina', unit: 'peso', salePrice: 0, initialQuantity: 0, minimumQuantity: 1,
    });
    assert.equal(productValues.categoryId, 'automatic-insumos-category');
    assert.equal(productValues.productType, 'RAW_MATERIAL');
  } finally {
    [Local.findOne, Category.findOrCreate, Supplier.findOne, Product.findOne, Product.create, ProductRecipeItem.count, ProductRecipeItem.destroy, Stock.create, sequelize.transaction] = originals;
  }
});

test('el formulario envía las materias primas del producto al servicio', async () => {
  const controller = new CatalogController();
  let receivedPayload;
  controller.catalogService.createProduct = async (_user, payload) => { receivedPayload = payload; };
  const req = {
    session: { user },
    body: {
      localId: 'branch-b', categoryId: 'category', supplierId: 'supplier', name: 'Hamburguesa', sku: '',
      unit: 'unidad', salePrice: '500', initialQuantity: '0', minimumQuantity: '0', productType: 'PRODUCT',
      recipeItems: [{ ingredientProductId: 'raw-patty', quantity: '1' }, { ingredientProductId: 'raw-bread', quantity: '1' }],
    },
  };
  let redirectTo;
  await controller.createProduct(req, { redirect: (path) => { redirectTo = path; } }, (error) => { throw error; });
  assert.equal(redirectTo, '/catalogo/productos');
  assert.deepEqual(receivedPayload.recipeItems, [
    { ingredientProductId: 'raw-patty', quantity: 1 },
    { ingredientProductId: 'raw-bread', quantity: 1 },
  ]);
});

test('el formulario de insumos los crea por separado y no envía categoría', async () => {
  const controller = new CatalogController();
  let receivedPayload;
  controller.catalogService.createProduct = async (_user, payload) => { receivedPayload = payload; };
  const req = { session: { user }, body: {
    localId: 'branch-b', supplierId: 'supplier', name: 'Harina', sku: '', unit: 'peso',
    description: '', initialQuantity: '5', minimumQuantity: '1',
  } };
  let redirectTo;
  await controller.createRawMaterial(req, { redirect: (path) => { redirectTo = path; } }, (error) => { throw error; });
  assert.equal(redirectTo, '/catalogo/productos#insumos');
  assert.equal(receivedPayload.productType, 'RAW_MATERIAL');
  assert.equal(receivedPayload.categoryId, '');
});

test('la validación acepta productos con receta y exige ingredientes si no es venta directa', async () => {
  const request = (body) => ({ body: {
    localId: '11111111-1111-4111-8111-111111111111',
    categoryId: '22222222-2222-4222-8222-222222222222',
    supplierId: '33333333-3333-4333-8333-333333333333',
    productType: 'PRODUCT', name: 'Hamburguesa', sku: '', unit: 'unidad',
    salePrice: '500', initialQuantity: '0', minimumQuantity: '0', ...body,
  } });
  const validRecipe = request({ recipeItems: [{ ingredientProductId: '44444444-4444-4444-8444-444444444444', quantity: '1' }] });
  for (const validator of productValidator) await validator.run(validRecipe);
  assert.equal(validationResult(validRecipe).isEmpty(), true);

  const missingRecipe = request({});
  for (const validator of productValidator) await validator.run(missingRecipe);
  assert.match(validationResult(missingRecipe).array().map((error) => error.msg).join(' '), /Agrega al menos una materia prima/);
});

test('la venta usa productos de la empresa y solo stock de la sucursal de venta', async () => {
  const original = Product.findAll;
  try {
    let query;
    Product.findAll = async (options) => { query = options; return []; };
    await new ProductRepository().listAvailableForSale('company', 'branch-b');
    assert.equal(query.where.companyId, 'company');
    assert.equal(query.where.localId[Op.not], null);
    assert.equal(query.include[0].where.localId, 'branch-b');
    assert.equal(query.include[0].required, false);
  } finally {
    Product.findAll = original;
  }
});

test('el formulario permite elegir una categoría de otra sucursal y muestra el stock local', async () => {
  const html = await ejs.renderFile(path.join(__dirname, '..', 'src', 'views', 'catalogo', 'productos.ejs'), {
    user, locals: [{ id: 'branch-b', name: 'Sucursal B' }],
    categories: [{ id: 'category-a', name: 'Bebidas', localId: 'branch-a', local: { name: 'Sucursal A' }, isActive: true }],
    products: [{
      id: 'product', name: 'Cafe', localId: 'branch-a', categoryId: 'category-a',
      category: { name: 'Bebidas' }, stocks: [{ localId: 'branch-b', currentQuantity: 3 }],
      salePrice: 10, unit: 'unidad', isActive: true,
    }],
    suppliers: [{ id: 'supplier', businessName: 'Distribuidora' }],
    rawMaterials: [{ id: 'raw-flour', name: 'Harina', unit: 'peso', local: { name: 'Sucursal B' } }], orderBy: 'codigo',
    formatProductQuantity, formatProductUnit, formatQuantityInput,
    supportMode: false, supportCompanyName: null, isProduction: false, canNavigate: () => true,
  });
  assert.match(html, /Bebidas \(Sucursal A\)/);
  assert.match(html, /3 unidad/);
  assert.match(html, /name="localId" value="branch-b"/);
  assert.match(html, /name="minimumQuantity"/);
  assert.match(html, /Stock mínimo para alertar/);
  assert.match(html, /name="noAdditionalIngredients" id="no-additional-ingredients" \/>/);
  assert.match(html, /Harina \(kg · Sucursal B\)/);
  assert.match(html, /action="\/catalogo\/productos"/);
  assert.match(html, /action="\/catalogo\/insumos"/);
  assert.match(html, /Nuevo insumo/);
  assert.match(html, /Catálogo de la empresa/);
});
