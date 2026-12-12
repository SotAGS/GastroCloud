import { Op, Transaction } from 'sequelize';
import { InventoryMovementType, InventoryOriginType } from '../enums/inventory-movement.enum';
import { StockRepository } from '../repositories/stock.repository';
import { InventoryMovementRepository } from '../repositories/inventory-movement.repository';
import { AuthUser } from '../interfaces/auth-user.interface';
import { Product, Stock } from '../models';
import { HttpError } from '../utils/http-error.util';
import { getTenantScope, TenantScope } from '../utils/tenant-scope.util';
import { DateRangeFilter } from '../utils/date-range.util';

export class StockService {
  private readonly stockRepository = new StockRepository();
  private readonly inventoryMovementRepository = new InventoryMovementRepository();

  async increaseFromPurchase(
    purchaseId: string,
    details: Array<{ productId: string; quantity: number }>,
    actorUserId: string,
    localId: string,
    transaction: Transaction,
  ): Promise<void> {
    for (const detail of details) {
      if (detail.quantity <= 0) continue;
      let stock = await this.stockRepository.findByProductId(detail.productId, localId, transaction);
      if (!stock) {
        stock = await this.stockRepository.createInitial(detail.productId, localId, transaction);
      }

      const previousQuantity = Number(stock.currentQuantity);
      const newQuantity = Number((previousQuantity + Number(detail.quantity)).toFixed(3));

      stock.currentQuantity = newQuantity;
      stock.lastMovementAt = new Date();
      await this.stockRepository.save(stock, transaction);

      await this.inventoryMovementRepository.create(
        {
          productId: detail.productId,
          stockId: stock.id,
          createdByUserId: actorUserId,
          movementType: InventoryMovementType.ENTRADA,
          originType: InventoryOriginType.COMPRA,
          originId: purchaseId,
          quantity: Number(detail.quantity),
          previousQuantity,
          newQuantity,
          notes: 'Ingreso por compra recibida',
        },
        transaction,
      );
    }
  }

  async listCurrentStock(scope: TenantScope, dateRange?: DateRangeFilter) {
    return this.stockRepository.listAll(scope, dateRange);
  }

  async updateMinimumQuantity(stockId: string, minimumQuantity: number, user: AuthUser): Promise<void> {
    if (!Number.isFinite(minimumQuantity) || minimumQuantity < 0 || Number(minimumQuantity.toFixed(3)) !== minimumQuantity) {
      throw new HttpError(400, 'El mínimo debe ser un número igual o mayor que cero, con hasta tres decimales.');
    }

    const scope = getTenantScope(user);
    const stock = await Stock.findOne({
      where: {
        id: stockId,
        ...(scope.localId ? { localId: scope.localId } : { localId: { [Op.not]: null } }),
      },
      include: [{ model: Product, where: { companyId: scope.companyId }, required: true }],
    });
    if (!stock) throw new HttpError(404, 'No se encontró el stock de esta sucursal.');

    stock.minimumQuantity = minimumQuantity;
    await stock.save();
  }
}
