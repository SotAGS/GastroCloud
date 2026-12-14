import { col, fn, Op, QueryTypes } from 'sequelize';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { SaleStatus } from '../enums/sale-status.enum';
import { ProductType } from '../enums/product-type.enum';
import { AuthUser } from '../interfaces/auth-user.interface';
import { InventoryMovement, Product, Sale, Stock } from '../models';
import { sequelize } from '../config/database.config';
import { getTenantScope } from '../utils/tenant-scope.util';
import { DateRangeFilter, timestampDateWhere } from '../utils/date-range.util';
import { formatProductQuantity } from '../utils/quantity-format.util';
import { HttpError } from '../utils/http-error.util';

export interface ReportTable {
  title: string;
  description: string;
  headers: string[];
  rows: string[][];
  chart?: {
    title: string;
    points: Array<{
      label: string;
      value: number;
      formattedValue: string;
      status?: 'ok' | 'warning' | 'critical';
      thresholdValue?: number;
    }>;
  };
}

export class ReportService {
  async getNamedReport(user: AuthUser, reportType: string, dateRange: DateRangeFilter): Promise<ReportTable> {
    const report = await this.getCompanyReport(user, dateRange);
    const money = (value: number) => new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(value);
    const quantity = (value: number | string, unit?: string) => formatProductQuantity(value, unit);

    switch (reportType) {
      case 'ventas-mensuales':
        return {
          title: 'Ventas por mes',
          description: 'Ventas agrupadas por mes y total acumulado dentro del rango seleccionado.',
          headers: ['Mes', 'Importe vendido', 'Ventas'],
          rows: [
            ...report.monthlySales.map((row) => [row.month, money(row.total), String(row.count)]),
            ['Ventas totales', money(report.salesTotal), String(report.salesCount)],
          ],
          chart: { title: 'Importe vendido por mes', points: report.monthlySales.map((row) => ({ label: row.month, value: row.total, formattedValue: money(row.total) })) },
        };
      case 'productos-mas-vendidos':
        return {
          title: 'Productos más vendidos',
          description: 'Los diez productos con mayor cantidad vendida en el rango seleccionado.',
          headers: ['Producto', 'Cantidad', 'Importe'],
          rows: report.bestSellingProducts.map((row) => [row.name, quantity(row.quantity, row.unit), money(row.total)]),
          chart: { title: 'Unidades vendidas por producto', points: report.bestSellingProducts.map((row) => ({ label: row.name, value: row.quantity, formattedValue: quantity(row.quantity, row.unit) })) },
        };
      case 'ventas-recientes':
        return {
          title: 'Ventas del período',
          description: 'Hasta 15 ventas más recientes dentro del rango seleccionado.',
          headers: ['Número', 'Fecha', 'Estado', 'Total'],
          rows: report.recentSales.map((sale) => [
            sale.saleNumber,
            new Date(sale.soldAt).toLocaleString('es-AR'),
            sale.status === 'CANCELLED' ? 'Anulada' : 'Completada',
            money(Number(sale.total)),
          ]),
          chart: { title: 'Importe de las ventas recientes', points: report.recentSales.slice(0, 12).reverse().map((sale) => ({ label: sale.saleNumber, value: Number(sale.total), formattedValue: money(Number(sale.total)) })) },
        };
      case 'compras-proveedor': {
        const scope = getTenantScope(user);
        const purchaseDateSql = [
          dateRange.from ? 'AND p.purchase_date >= :dateFrom' : '',
          dateRange.to ? 'AND p.purchase_date <= :dateTo' : '',
          scope.localId ? 'AND p.local_id = :localId' : '',
        ].filter(Boolean).join('\n');
        const rows = await sequelize.query<{ supplier: string; orders: string; received: string }>(
          `SELECT s.business_name AS supplier,
                  count(DISTINCT p.id)::text AS orders,
                  COALESCE(sum(pd.received_quantity * pd.unit_cost), 0)::text AS received
           FROM purchase p
           JOIN supplier s ON s.id = p.supplier_id AND s.company_id = p.company_id
           LEFT JOIN purchase_detail pd ON pd.purchase_id = p.id
           WHERE p.company_id = :companyId ${purchaseDateSql}
           GROUP BY s.id, s.business_name
           ORDER BY sum(pd.received_quantity * pd.unit_cost) DESC NULLS LAST, s.business_name ASC`,
          {
            replacements: {
              companyId: scope.companyId,
              ...(dateRange.from ? { dateFrom: dateRange.from } : {}),
              ...(dateRange.to ? { dateTo: dateRange.to } : {}),
              ...(scope.localId ? { localId: scope.localId } : {}),
            },
            type: QueryTypes.SELECT,
          },
        );
        const chartPoints = rows.slice(0, 12).map((row) => ({ label: row.supplier, value: Number(row.received), formattedValue: money(Number(row.received)) }));
        return {
          title: 'Compras por proveedor',
          description: 'Pedidos realizados a cada proveedor e importe de lo recibido en el período.',
          headers: ['Proveedor', 'Pedidos', 'Importe recibido'],
          rows: rows.map((row) => [row.supplier, row.orders, money(Number(row.received))]),
          chart: { title: 'Importe recibido por proveedor', points: chartPoints },
        };
      }
      case 'entregas-proveedores': {
        const scope = getTenantScope(user);
        const filters = [
          dateRange.from ? 'AND p.purchase_date >= :dateFrom' : '',
          dateRange.to ? 'AND p.purchase_date <= :dateTo' : '',
          scope.localId ? 'AND p.local_id = :localId' : '',
        ].filter(Boolean).join('\n');
        const rows = await sequelize.query<{
          supplier: string;
          orders: string;
          complete: string;
          partial: string;
          none: string;
        }>(
          `WITH deliveries AS (
             SELECT p.id, p.supplier_id,
                    count(pd.id)::int AS detail_count,
                    (count(pd.id) FILTER (WHERE pd.received_quantity >= pd.quantity))::int AS complete_details,
                    (count(pd.id) FILTER (WHERE pd.received_quantity > 0))::int AS delivered_details
             FROM purchase p
             LEFT JOIN purchase_detail pd ON pd.purchase_id = p.id
             WHERE p.company_id = :companyId
               AND p.status <> :cancelledStatus
               ${filters}
             GROUP BY p.id, p.supplier_id
           )
           SELECT s.business_name AS supplier,
                  count(*)::text AS orders,
                  (count(*) FILTER (WHERE d.detail_count > 0 AND d.complete_details = d.detail_count))::text AS complete,
                  (count(*) FILTER (WHERE d.delivered_details > 0 AND d.complete_details < d.detail_count))::text AS partial,
                  (count(*) FILTER (WHERE d.delivered_details = 0))::text AS none
           FROM deliveries d
           JOIN supplier s ON s.id = d.supplier_id
           GROUP BY s.id, s.business_name
           ORDER BY count(*) FILTER (WHERE d.detail_count > 0 AND d.complete_details = d.detail_count) DESC,
                    count(*) FILTER (WHERE d.delivered_details > 0 AND d.complete_details < d.detail_count) DESC,
                    s.business_name ASC`,
          {
            replacements: {
              companyId: scope.companyId,
              cancelledStatus: PurchaseStatus.CANCELADA,
              ...(dateRange.from ? { dateFrom: dateRange.from } : {}),
              ...(dateRange.to ? { dateTo: dateRange.to } : {}),
              ...(scope.localId ? { localId: scope.localId } : {}),
            },
            type: QueryTypes.SELECT,
          },
        );
        return {
          title: 'Cumplimiento de proveedores',
          description: 'Cada pedido no cancelado se clasifica según sus renglones recibidos. Se excluyen las compras canceladas.',
          headers: ['Proveedor', 'Pedidos evaluados', 'Entregó todo', 'Entregó parcialmente', 'No entregó', 'Entregas completas (%)'],
          rows: rows.map((row) => {
            const orders = Number(row.orders);
            const complete = Number(row.complete);
            const completionRate = orders ? (complete / orders) * 100 : 0;
            return [row.supplier, String(orders), String(complete), String(row.partial), String(row.none), `${completionRate.toFixed(1)}%`];
          }),
          chart: {
            title: 'Entregas completas por proveedor',
            points: rows.map((row) => ({
              label: row.supplier,
              value: Number(row.complete),
              formattedValue: `${row.complete} completas · ${row.partial} parciales · ${row.none} sin entrega`,
              status: 'ok' as const,
            })),
          },
        };
      }
      case 'stock-periodo':
      case 'stock-bajo': {
        const rows = await this.getStockAtPeriod(user, dateRange);
        const products = new Map<string, typeof rows[number]>();
        for (const row of rows) {
          const productKey = `${row.product}\u0000${row.unit}`;
          const existing = products.get(productKey);
          if (!existing) products.set(productKey, { ...row });
          else {
            existing.openingQuantity += row.openingQuantity;
            existing.closingQuantity += row.closingQuantity;
            existing.minimumQuantity += row.minimumQuantity;
            existing.change += row.change;
          }
        }
        const selected = [...products.values()].filter((row) =>
          reportType !== 'stock-bajo' || row.productType === ProductType.RAW_MATERIAL,
        );
        if (reportType === 'stock-bajo') {
          const urgency = (row: typeof selected[number]) => {
            if (row.closingQuantity <= 0 || row.closingQuantity <= row.minimumQuantity) return 0;
            if (row.minimumQuantity > 0 && row.closingQuantity <= row.minimumQuantity * 1.25) return 1;
            return 2;
          };
          selected.sort((left, right) => urgency(left) - urgency(right) || left.product.localeCompare(right.product, 'es'));
        }
        return reportType === 'stock-bajo'
          ? {
              title: 'Estado del stock de insumos',
              description: 'Verde: stock holgado. Amarillo: hasta 25% por encima del mínimo. Rojo: stock en el mínimo o por debajo. Un mínimo igual a cero se considera sin alerta configurada.',
              headers: ['Insumo', 'Disponible', 'Mínimo', 'Estado'],
              rows: selected.map((row) => {
                const status = row.closingQuantity <= 0 || row.closingQuantity <= row.minimumQuantity
                  ? 'Crítico'
                  : row.minimumQuantity > 0 && row.closingQuantity <= row.minimumQuantity * 1.25
                    ? 'Próximo al mínimo'
                    : 'Correcto';
                return [row.product, quantity(row.closingQuantity, row.unit), quantity(row.minimumQuantity, row.unit), status];
              }),
              chart: {
                title: 'Nivel de stock y umbral mínimo',
                points: selected.slice(0, 15).map((row) => ({
                  label: row.product,
                  value: row.closingQuantity,
                  formattedValue: `${quantity(row.closingQuantity, row.unit)} · mín. ${quantity(row.minimumQuantity, row.unit)}`,
                  status: row.closingQuantity <= 0 || row.closingQuantity <= row.minimumQuantity
                    ? 'critical' as const
                    : row.minimumQuantity > 0 && row.closingQuantity <= row.minimumQuantity * 1.25
                      ? 'warning' as const
                      : 'ok' as const,
                  thresholdValue: row.minimumQuantity,
                })),
              },
            }
          : {
              title: 'Existencias de la empresa',
              description: 'Stock al inicio y al cierre del período, calculado desde los movimientos registrados.',
              headers: ['Producto', 'Stock inicial', 'Entradas/salidas netas', 'Stock final'],
              rows: selected.map((row) => [row.product, quantity(row.openingQuantity, row.unit), quantity(row.change, row.unit), quantity(row.closingQuantity, row.unit)]),
              chart: { title: 'Stock final por producto', points: selected.slice(0, 15).map((row) => ({ label: row.product, value: row.closingQuantity, formattedValue: quantity(row.closingQuantity, row.unit) })) },
            };
      }
      case 'movimientos-stock': {
        const scope = getTenantScope(user);
        const filters = [
          dateRange.startAt ? 'AND m.movement_date >= :startAt' : '',
          dateRange.endExclusive ? 'AND m.movement_date < :endExclusive' : '',
          scope.localId ? 'AND st.local_id = :localId' : '',
        ].filter(Boolean).join('\n');
        const rows = await sequelize.query<{
          date: Date; product: string; unit: string; movementType: string; originType: string; quantity: string;
        }>(
          `SELECT m.movement_date AS date, p.name AS product, p.unit,
                  m.movement_type AS "movementType", m.origin_type AS "originType", m.quantity::text AS quantity
           FROM inventory_movement m
           JOIN product p ON p.id = m.product_id
           JOIN stock st ON st.id = m.stock_id
           WHERE p.company_id = :companyId ${filters}
           ORDER BY m.movement_date DESC, m.created_at DESC
           LIMIT 2000`,
          {
            replacements: {
              companyId: scope.companyId,
              ...(dateRange.startAt ? { startAt: dateRange.startAt } : {}),
              ...(dateRange.endExclusive ? { endExclusive: dateRange.endExclusive } : {}),
              ...(scope.localId ? { localId: scope.localId } : {}),
            },
            type: QueryTypes.SELECT,
          },
        );
        const movementCounts = new Map<string, number>();
        rows.forEach((row) => {
          const label = row.movementType === 'ENTRADA' ? 'Entrada' : row.movementType === 'SALIDA' ? 'Salida' : 'Ajuste';
          movementCounts.set(label, (movementCounts.get(label) ?? 0) + 1);
        });
        return {
          title: 'Movimientos de stock',
          description: 'Entradas, salidas y ajustes de inventario registrados en el período (máximo 2.000 filas).',
          headers: ['Fecha', 'Producto', 'Movimiento', 'Origen', 'Cantidad'],
          rows: rows.map((row) => [
            new Date(row.date).toLocaleString('es-AR'), row.product,
            row.movementType === 'ENTRADA' ? 'Entrada' : row.movementType === 'SALIDA' ? 'Salida' : 'Ajuste',
            row.originType === 'COMPRA' ? 'Compra' : row.originType === 'VENTA' ? 'Venta' : 'Ajuste manual',
            quantity(row.quantity, row.unit),
          ]),
          chart: { title: 'Movimientos por tipo', points: [...movementCounts].map(([label, value]) => ({ label, value, formattedValue: String(value) })) },
        };
      }
      default:
        throw new HttpError(404, 'El reporte solicitado no existe.');
    }
  }

  private async getStockAtPeriod(user: AuthUser, dateRange: DateRangeFilter) {
    const scope = getTenantScope(user);
    const localFilter = scope.localId ? 'AND l.id = :localId' : '';
    const openingJoin = dateRange.startAt
      ? `LEFT JOIN LATERAL (
           SELECT m.new_quantity FROM inventory_movement m
           WHERE m.stock_id = st.id AND m.movement_date < :startAt
           ORDER BY m.movement_date DESC, m.created_at DESC, m.id DESC LIMIT 1
         ) opening ON true`
      : '';
    const closingJoin = dateRange.endExclusive
      ? `LEFT JOIN LATERAL (
           SELECT m.new_quantity FROM inventory_movement m
           WHERE m.stock_id = st.id AND m.movement_date < :endExclusive
           ORDER BY m.movement_date DESC, m.created_at DESC, m.id DESC LIMIT 1
         ) closing ON true`
      : '';
    const openingValue = dateRange.startAt ? 'COALESCE(opening.new_quantity, 0)' : '0';
    const closingValue = dateRange.endExclusive ? 'COALESCE(closing.new_quantity, 0)' : 'st.current_quantity';
    const rows = await sequelize.query<{
      local: string; product: string; productType: ProductType; unit: string; minimum: string; opening: string; closing: string;
    }>(
      `SELECT l.name AS local, p.name AS product, p.product_type AS "productType", p.unit,
              st.minimum_quantity::text AS minimum,
              (${openingValue})::text AS opening,
              (${closingValue})::text AS closing
       FROM stock st
       JOIN product p ON p.id = st.product_id
       JOIN local l ON l.id = st.local_id
       ${openingJoin}
       ${closingJoin}
       WHERE p.company_id = :companyId ${localFilter}
       ORDER BY l.name ASC, p.name ASC`,
      {
        replacements: {
          companyId: scope.companyId,
          ...(dateRange.startAt ? { startAt: dateRange.startAt } : {}),
          ...(dateRange.endExclusive ? { endExclusive: dateRange.endExclusive } : {}),
          ...(scope.localId ? { localId: scope.localId } : {}),
        },
        type: QueryTypes.SELECT,
      },
    );
    return rows.map((row) => {
      const openingQuantity = Number(row.opening);
      const closingQuantity = Number(row.closing);
      return {
        local: row.local,
        product: row.product,
        productType: row.productType,
        unit: row.unit,
        minimumQuantity: Number(row.minimum),
        openingQuantity,
        closingQuantity,
        change: closingQuantity - openingQuantity,
      };
    });
  }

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

    const [salesTotal, salesCount, purchasesTotal, monthlySales, recentSales, stocks, movementCount] = await Promise.all([
      Sale.sum('total', {
        where: { companyId, status: SaleStatus.COMPLETED, ...saleDateWhere },
      }),
      Sale.count({ where: { companyId, status: SaleStatus.COMPLETED, ...saleDateWhere } }),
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
        where: { companyId, ...timestampDateWhere(dateRange, 'soldAt') },
        order: [['soldAt', 'DESC']],
        limit: 15,
      }),
      Stock.findAll({
        include: [
          { model: Product, where: { companyId }, attributes: ['id', 'name', 'unit'] },
        ],
        order: [['currentQuantity', 'ASC']],
      }),
      InventoryMovement.count({
        where: timestampDateWhere(dateRange, 'movementDate'),
        include: [{ model: Product, where: { companyId }, attributes: [] }],
      }),
    ]);

    const [bestSellingProducts] = await Promise.all([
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
    ]);

    const lowStock = stocks.filter((stock) => Number(stock.currentQuantity) <= Number(stock.minimumQuantity));

    return {
      salesTotal: Number(salesTotal ?? 0),
      salesCount,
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
      bestSellingProducts: bestSellingProducts.map((row) => ({
        ...row,
        quantity: Number(row.quantity),
        total: Number(row.total),
      })),
      recentSales,
      lowStock,
      movementCount,
    };
  }
}
