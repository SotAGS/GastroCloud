import { col, fn, Op, QueryTypes } from 'sequelize';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { SaleStatus } from '../enums/sale-status.enum';
import { AuthUser } from '../interfaces/auth-user.interface';
import { InventoryMovement, Local, Product, Sale, Stock } from '../models';
import { sequelize } from '../config/database.config';
import { getTenantScope } from '../utils/tenant-scope.util';
import { DateRangeFilter, timestampDateWhere } from '../utils/date-range.util';

export class ReportService {
  async getCompanyReport(user: AuthUser, dateRange: DateRangeFilter) {
    const { companyId } = getTenantScope(user);
    const saleDateWhere = timestampDateWhere(dateRange, 'soldAt');
    const purchaseDateSql = [
      dateRange.from ? 'AND p.purchase_date >= :dateFrom' : '',
      dateRange.to ? 'AND p.purchase_date <= :dateTo' : '',
    ].filter(Boolean).join('\n             ');
    const replacements: Record<string, string> = { companyId };
    if (dateRange.from) replacements.dateFrom = dateRange.from;
    if (dateRange.to) replacements.dateTo = dateRange.to;

    const [salesTotal, purchasesTotal, monthlySales, localTotals, recentSales, stocks, movementCount] = await Promise.all([
      Sale.sum('total', {
        where: { companyId, status: SaleStatus.COMPLETED, ...saleDateWhere },
      }),
      sequelize.query<{ total: string }>(
        `SELECT COALESCE(SUM(pd.received_quantity * pd.unit_cost), 0)::text AS total
         FROM purchase p
         JOIN purchase_detail pd ON pd.purchase_id = p.id
         WHERE p.company_id = :companyId
           ${purchaseDateSql}
           AND p.status IN (:partialStatus, :completeStatus, :closedShortageStatus, :closedStatus)`,
        {
          replacements: {
            ...replacements,
            partialStatus: PurchaseStatus.PARCIALMENTE_COMPLETA,
            completeStatus: PurchaseStatus.COMPLETA,
            closedShortageStatus: PurchaseStatus.CERRADA_CON_FALTANTE,
            closedStatus: PurchaseStatus.CERRADA,
          },
          type: QueryTypes.SELECT,
        },
      ),
      Sale.findAll({
        attributes: [
          [fn('date_trunc', 'month', col('sold_at')), 'month'],
          [fn('sum', col('total')), 'total'],
          [fn('count', col('id')), 'count'],
        ],
        where: { companyId, status: SaleStatus.COMPLETED, ...saleDateWhere },
        group: [fn('date_trunc', 'month', col('sold_at'))],
        order: [[fn('date_trunc', 'month', col('sold_at')), 'ASC']],
      }),
      Sale.findAll({
        attributes: ['localId', [fn('sum', col('total')), 'total'], [fn('count', col('id')), 'count']],
        where: { companyId, status: SaleStatus.COMPLETED, ...saleDateWhere },
        group: ['local_id'],
      }),
      Sale.findAll({
        where: { companyId, ...timestampDateWhere(dateRange, 'soldAt') },
        include: [{ model: Local, attributes: ['id', 'name'] }],
        order: [['soldAt', 'DESC']],
        limit: 15,
      }),
      Stock.findAll({
        include: [
          { model: Product, where: { companyId }, attributes: ['id', 'name', 'unit'] },
          { model: Local, where: { companyId }, attributes: ['id', 'name'] },
        ],
        order: [['currentQuantity', 'ASC']],
      }),
      InventoryMovement.count({
        where: timestampDateWhere(dateRange, 'movementDate'),
        include: [{ model: Product, where: { companyId }, attributes: [] }],
      }),
    ]);

    const [locals, bestSellingProducts, stockByLocal] = await Promise.all([
      Local.findAll({ where: { companyId }, attributes: ['id', 'name'], order: [['name', 'ASC']] }),
      sequelize.query<{ productId: string; name: string; unit: string; quantity: string; total: string }>(
        `SELECT p.id AS "productId", p.name, p.unit, SUM(sd.quantity)::text AS quantity, SUM(sd.line_total)::text AS total
         FROM sale_detail sd JOIN sale s ON s.id = sd.sale_id JOIN product p ON p.id = sd.product_id
         WHERE s.company_id = :companyId AND s.status = :status
           ${dateRange.from ? 'AND s.sold_at >= :startAt' : ''}
           ${dateRange.to ? 'AND s.sold_at < :endExclusive' : ''}
         GROUP BY p.id, p.name, p.unit ORDER BY SUM(sd.quantity) DESC LIMIT 10`,
        {
          replacements: {
            ...replacements,
            status: SaleStatus.COMPLETED,
            ...(dateRange.startAt ? { startAt: dateRange.startAt } : {}),
            ...(dateRange.endExclusive ? { endExclusive: dateRange.endExclusive } : {}),
          },
          type: QueryTypes.SELECT,
        },
      ),
      Stock.findAll({
        attributes: ['localId', 'productId', 'currentQuantity'],
        include: [
          { model: Product, where: { companyId }, attributes: ['id', 'name', 'unit'] },
          { model: Local, where: { companyId }, attributes: ['id', 'name'] },
        ],
        order: [['localId', 'ASC'], ['productId', 'ASC']],
      }),
    ]);

    const localTotalsById = new Map(
      localTotals.map((row) => [
        String(row.get('localId')),
        { total: Number(row.get('total')), count: Number(row.get('count')) },
      ]),
    );
    const lowStock = stocks.filter((stock) => Number(stock.currentQuantity) <= Number(stock.minimumQuantity));

    return {
      salesTotal: Number(salesTotal ?? 0),
      purchasesTotal: Number(purchasesTotal[0]?.total ?? 0),
      monthlySales: monthlySales.map((row) => {
        const month = row.get('month');
        const monthDate = month instanceof Date ? month : new Date(String(month));
        return {
          month: monthDate.toLocaleDateString('es-AR', { month: 'short', year: 'numeric' }),
          total: Number(row.get('total')),
          count: Number(row.get('count')),
        };
      }),
      salesByLocal: locals.map((local) => {
        const total = localTotalsById.get(local.id);
        return { name: local.name, total: Number(total?.total ?? 0), count: Number(total?.count ?? 0) };
      }),
      bestSellingProducts: bestSellingProducts.map((row) => ({
        ...row,
        quantity: Number(row.quantity),
        total: Number(row.total),
      })),
      stockByLocal: stockByLocal.map((stock) => ({
        local: stock.local,
        product: stock.product,
        quantity: Number(stock.currentQuantity),
      })),
      recentSales,
      lowStock,
      movementCount,
    };
  }
}
