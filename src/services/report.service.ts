import { Op, col, fn, QueryTypes } from 'sequelize';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { SaleStatus } from '../enums/sale-status.enum';
import { AuthUser } from '../interfaces/auth-user.interface';
import { InventoryMovement, Local, Product, Sale, Stock } from '../models';
import { sequelize } from '../config/database.config';
import { getTenantScope } from '../utils/tenant-scope.util';

export class ReportService {
  async getCompanyReport(user: AuthUser) {
    const { companyId } = getTenantScope(user);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yearStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);

    const [todaySales, monthSales, monthPurchases, monthlySales, localTotals, recentSales, stocks, movementCount] =
      await Promise.all([
        Sale.sum('total', {
          where: { companyId, status: SaleStatus.COMPLETED, soldAt: { [Op.gte]: todayStart } },
        }),
        Sale.sum('total', {
          where: { companyId, status: SaleStatus.COMPLETED, soldAt: { [Op.gte]: monthStart } },
        }),
        sequelize.query<{ total: string }>(
          `SELECT COALESCE(SUM(pd.received_quantity * pd.unit_cost), 0)::text AS total
           FROM purchase p
           JOIN purchase_detail pd ON pd.purchase_id = p.id
           WHERE p.company_id = :companyId
             AND p.purchase_date >= :monthStart
             AND p.status IN (:partialStatus, :completeStatus, :closedShortageStatus, :closedStatus)`,
          {
            replacements: {
              companyId,
              monthStart,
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
          where: {
            companyId,
            status: SaleStatus.COMPLETED,
            soldAt: { [Op.gte]: yearStart },
          },
          group: [fn('date_trunc', 'month', col('sold_at'))],
          order: [[fn('date_trunc', 'month', col('sold_at')), 'ASC']],
          raw: false,
        }),
        Sale.findAll({
          attributes: ['localId', [fn('sum', col('total')), 'total'], [fn('count', col('id')), 'count']],
          where: { companyId, status: SaleStatus.COMPLETED, soldAt: { [Op.gte]: monthStart } },
          group: ['local_id'],
          raw: false,
        }),
        Sale.findAll({
          where: { companyId },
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
        InventoryMovement.count({ include: [{ model: Product, where: { companyId }, attributes: [] }] }),
      ]);

    const [locals, bestSellingProducts, stockByLocal] = await Promise.all([Local.findAll({
      where: { companyId },
      attributes: ['id', 'name'],
      order: [['name', 'ASC']],
    }),
    sequelize.query<{ productId: string; name: string; unit: string; quantity: string; total: string }>(
      `SELECT p.id AS "productId", p.name, p.unit, SUM(sd.quantity)::text AS quantity, SUM(sd.line_total)::text AS total
       FROM sale_detail sd JOIN sale s ON s.id = sd.sale_id JOIN product p ON p.id = sd.product_id
       WHERE s.company_id = :companyId AND s.status = :status
       GROUP BY p.id, p.name, p.unit ORDER BY SUM(sd.quantity) DESC LIMIT 10`,
      { replacements: { companyId, status: SaleStatus.COMPLETED }, type: QueryTypes.SELECT },
    ),
    Stock.findAll({
      attributes: ['localId', 'productId', 'currentQuantity'],
      include: [
        { model: Product, where: { companyId }, attributes: ['id', 'name', 'unit'] },
        { model: Local, where: { companyId }, attributes: ['id', 'name'] },
      ],
      order: [['localId', 'ASC'], ['productId', 'ASC']],
    })]);
    const localTotalsById = new Map(
      localTotals.map((row) => [
        String(row.get('localId')),
        { total: Number(row.get('total')), count: Number(row.get('count')) },
      ]),
    );
    const lowStock = stocks.filter((stock) => Number(stock.currentQuantity) <= Number(stock.minimumQuantity));

    return {
      todaySales: Number(todaySales ?? 0),
      monthSales: Number(monthSales ?? 0),
      monthPurchases: Number(monthPurchases[0]?.total ?? 0),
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
