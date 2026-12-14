const test = require('node:test');
const assert = require('node:assert/strict');
const { ReportService } = require('../dist/services/report.service.js');
const { sequelize } = require('../dist/config/database.config.js');

test('el reporte de stock distingue insumos críticos, próximos al mínimo y correctos', async () => {
  const service = new ReportService();
  service.getCompanyReport = async () => ({
    salesTotal: 0, salesCount: 0, purchasesTotal: 0, monthlySales: [],
    bestSellingProducts: [], recentSales: [], lowStock: [], movementCount: 0,
  });
  service.getStockAtPeriod = async () => [
    { local: 'Local', product: 'Queso', productType: 'RAW_MATERIAL', unit: 'unidad', minimumQuantity: 10, openingQuantity: 4, closingQuantity: 4, change: 0 },
    { local: 'Local', product: 'Cebolla', productType: 'RAW_MATERIAL', unit: 'kg', minimumQuantity: 10, openingQuantity: 12, closingQuantity: 12, change: 0 },
    { local: 'Local', product: 'Orégano', productType: 'RAW_MATERIAL', unit: 'g', minimumQuantity: 10, openingQuantity: 20, closingQuantity: 20, change: 0 },
    { local: 'Local', product: 'Pizza', productType: 'PRODUCT', unit: 'unidad', minimumQuantity: 10, openingQuantity: 1, closingQuantity: 1, change: 0 },
  ];

  const report = await service.getNamedReport(
    { id: 'user', companyId: 'company', localId: 'local', role: 'ADMIN' },
    'stock-bajo',
    { from: '', to: '', startAt: null, endExclusive: null },
  );

  assert.deepEqual(report.chart.points.map((point) => [point.label, point.status]), [
    ['Queso', 'critical'], ['Cebolla', 'warning'], ['Orégano', 'ok'],
  ]);
  assert.equal(report.rows.length, 3);
  assert.equal(report.headers.includes('Estado'), true);
});

test('el reporte mensual incluye las ventas totales del período', async () => {
  const service = new ReportService();
  service.getCompanyReport = async () => ({
    salesTotal: 18750, salesCount: 5, purchasesTotal: 0,
    monthlySales: [
      { month: 'nov 2026', total: 7500, count: 2 },
      { month: 'dic 2026', total: 11250, count: 3 },
    ],
    bestSellingProducts: [], recentSales: [], lowStock: [], movementCount: 0,
  });

  const report = await service.getNamedReport(
    { id: 'user', companyId: 'company', localId: 'local', role: 'ADMIN' },
    'ventas-mensuales',
    { from: '', to: '', startAt: null, endExclusive: null },
  );

  assert.equal(report.rows.length, 3);
  assert.equal(report.rows[2][0], 'Ventas totales');
  assert.equal(report.rows[2][2], '5');
  assert.equal(report.chart.points.length, 2);
});

test('el reporte de cumplimiento clasifica pedidos completos, parciales y sin entrega', async () => {
  const service = new ReportService();
  service.getCompanyReport = async () => ({
    salesTotal: 0, salesCount: 0, purchasesTotal: 0, monthlySales: [],
    bestSellingProducts: [], recentSales: [], lowStock: [], movementCount: 0,
  });
  const originalQuery = sequelize.query;
  sequelize.query = async (sql, options) => {
    assert.match(sql, /received_quantity/);
    assert.match(sql, /cancelledStatus/);
    assert.equal(options.replacements.companyId, 'company');
    return [{ supplier: 'Panadería Demo', orders: '4', complete: '2', partial: '1', none: '1' }];
  };

  try {
    const report = await service.getNamedReport(
      { id: 'user', companyId: 'company', localId: 'local', role: 'ADMIN' },
      'entregas-proveedores',
      { from: '2026-12-01', to: '2026-12-14', startAt: null, endExclusive: null },
    );
    assert.deepEqual(report.rows, [['Panadería Demo', '4', '2', '1', '1', '50.0%']]);
    assert.equal(report.chart.points[0].value, 2);
  } finally {
    sequelize.query = originalQuery;
  }
});
