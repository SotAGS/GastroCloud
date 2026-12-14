const test = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const { CatalogService } = require('../dist/services/catalog.service.js');
const { ProductRepository } = require('../dist/repositories/product.repository.js');
const { Product, Category, Local, Stock, Supplier, ProductRecipeItem } = require('../dist/models/index.js');
const { sequelize } = require('../dist/config/database.config.js');
const { formatProductQuantity, formatProductUnit, formatQuantityInput } = require('../dist/utils/quantity-format.util.js');
const ejs = require('ejs');
const path = require('node:path');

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
    suppliers: [{ id: 'supplier', businessName: 'Distribuidora' }], rawMaterials: [], orderBy: 'codigo',
    formatProductQuantity, formatProductUnit, formatQuantityInput,
    supportMode: false, supportCompanyName: null, isProduction: false, canNavigate: () => true,
  });
  assert.match(html, /Bebidas \(Sucursal A\)/);
  assert.match(html, /3 unidad/);
  assert.match(html, /name="localId" value="branch-b"/);
  assert.match(html, /name="minimumQuantity"/);
  assert.match(html, /Stock mínimo para alertar/);
  assert.match(html, /Catálogo de la empresa/);
});
