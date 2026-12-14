import { Transaction } from 'sequelize';
import { sequelize } from '../config/database.config';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { CreatePurchaseDto } from '../interfaces/dto.interface';
import { Product, Purchase, Supplier } from '../models';
import { PurchaseRepository } from '../repositories/purchase.repository';
import { HttpError } from '../utils/http-error.util';
import { generatePurchaseNumber } from '../utils/string.util';
import { StockService } from './stock.service';
import { AuthUser } from '../interfaces/auth-user.interface';
import { getTenantScope } from '../utils/tenant-scope.util';
import { getPurchaseState } from '../states/purchase/purchase-state.factory';
import { DateRangeFilter } from '../utils/date-range.util';

export class PurchaseService {
  private readonly purchaseRepository = new PurchaseRepository();
  private readonly stockService = new StockService();

  async listPurchases(user: AuthUser, dateRange?: DateRangeFilter) {
    return this.purchaseRepository.listAll(getTenantScope(user), dateRange);
  }

  async getById(id: string, user: AuthUser) {
    const purchase = await this.purchaseRepository.findByIdWithDetails(id, getTenantScope(user));
    if (!purchase) {
      throw new HttpError(404, 'Compra no encontrada');
    }
    return purchase;
  }

  async createPurchasesFromCart(payload: Omit<CreatePurchaseDto, 'supplierId'>, user: AuthUser) {
    const scope = getTenantScope(user);
    const localId = user.localId;
    if (!localId) {
      throw new HttpError(403, 'La cuenta no tiene una sucursal asignada para registrar compras.');
    }

    if (!payload.details?.length) throw new HttpError(400, 'El carrito debe incluir al menos un producto.');
    if (payload.details.some((item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || !Number.isFinite(Number(item.unitCost)) || Number(item.unitCost) < 0)) {
      throw new HttpError(400, 'Revisa las cantidades y los costos del carrito.');
    }

    return sequelize.transaction(async (transaction) => {
      const productIds = [...new Set(payload.details.map((item) => item.productId))];
      const products = await Product.findAll({
        where: { id: productIds, companyId: scope.companyId, localId, isActive: true },
        include: [{ model: Supplier, where: { companyId: scope.companyId, isActive: true }, required: true }],
        transaction,
      });
      if (products.length !== productIds.length) {
        throw new HttpError(400, 'Hay productos inactivos, sin proveedor activo o asignados a otra sucursal. Corrige el catálogo antes de comprar.');
      }

      const productById = new Map(products.map((product) => [product.id, product]));
      const groups = new Map<string, { supplierName: string; details: CreatePurchaseDto['details'] }>();
      for (const detail of payload.details) {
        const product = productById.get(detail.productId);
        const supplier = product?.supplier;
        if (!product || !supplier) throw new HttpError(400, 'Cada producto del carrito debe tener un proveedor activo.');
        const group = groups.get(supplier.id) ?? { supplierName: supplier.businessName, details: [] };
        group.details.push({
          productId: detail.productId,
          quantity: Number(detail.quantity),
          unitCost: Number(detail.unitCost),
        });
        groups.set(supplier.id, group);
      }

      const createdPurchases: Purchase[] = [];
      const orderedGroups = [...groups.entries()].sort((left, right) => left[1].supplierName.localeCompare(right[1].supplierName, 'es'));
      for (const [supplierId, group] of orderedGroups) {
        const purchasePayload: CreatePurchaseDto = {
          supplierId,
          purchaseDate: payload.purchaseDate,
          observations: payload.observations,
          details: group.details,
        };
        const subtotal = group.details.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
        const purchase = await this.purchaseRepository.createWithDetails(
          purchasePayload,
          user.id,
          scope.companyId,
          localId,
          generatePurchaseNumber(),
          Number(subtotal.toFixed(2)),
          transaction,
        );
        const completePurchase = await this.purchaseRepository.findByIdWithDetails(purchase.id, scope, transaction);
        if (!completePurchase) throw new HttpError(500, 'No fue posible recuperar una compra creada.');
        createdPurchases.push(completePurchase);
      }
      return createdPurchases;
    });
  }

  async receivePurchase(
    purchaseId: string,
    receivedQuantities: Record<string, string | number> | undefined,
    user: AuthUser,
  ) {
    const scope = getTenantScope(user);
    return sequelize.transaction(async (transaction: Transaction) => {
      const lockedPurchase = await this.purchaseRepository.lockById(purchaseId, scope, transaction);
      if (!lockedPurchase) {
        throw new HttpError(404, 'Compra no encontrada');
      }
      const purchase = await this.purchaseRepository.findByIdWithDetails(purchaseId, scope, transaction);
      if (!purchase) throw new HttpError(404, 'Compra no encontrada');

      const state = getPurchaseState(purchase.status);
      if (!purchase.details?.length) throw new HttpError(409, 'No se puede recibir una compra sin detalles.');
      if (!purchase.localId) throw new HttpError(409, 'La compra no tiene una sucursal asociada.');
      if (purchase.details.some((detail) => detail.product?.companyId !== scope.companyId || !detail.product?.localId)) {
        throw new HttpError(409, 'La compra contiene productos sin una asignación válida a su sucursal.');
      }

      const knownDetailIds = new Set(purchase.details.map((detail) => detail.id));
      if (receivedQuantities && Object.keys(receivedQuantities).some((id) => !knownDetailIds.has(id))) {
        throw new HttpError(400, 'La recepción incluye un producto que no pertenece a esta compra.');
      }

      const receivedItems: Array<{ productId: string; quantity: number }> = [];
      for (const detail of purchase.details) {
        const orderedQuantity = Number(detail.quantity);
        const alreadyReceived = Number(detail.receivedQuantity ?? 0);
        const remaining = Number((orderedQuantity - alreadyReceived).toFixed(3));
        const rawQuantity = receivedQuantities === undefined
          ? remaining
          : receivedQuantities[detail.id] ?? 0;
        const deliveryQuantity = Number(rawQuantity);
        if (!Number.isFinite(deliveryQuantity) || deliveryQuantity < 0 || deliveryQuantity > remaining) {
          throw new HttpError(400, `La cantidad recibida de ${detail.product?.name ?? 'un producto'} debe estar entre 0 y ${remaining}.`);
        }
        const roundedDelivery = Number(deliveryQuantity.toFixed(3));
        if (roundedDelivery > 0) {
          detail.receivedQuantity = Number((alreadyReceived + roundedDelivery).toFixed(3));
          await detail.save({ transaction });
          receivedItems.push({ productId: detail.productId, quantity: roundedDelivery });
        }
      }

      if (!receivedItems.length) throw new HttpError(400, 'Ingresa al menos una cantidad recibida mayor que cero.');
      await this.stockService.increaseFromPurchase(purchase.id, receivedItems, user.id, purchase.localId, transaction);

      const isComplete = purchase.details.every(
        (detail) => Number(detail.receivedQuantity) >= Number(detail.quantity),
      );
      await this.purchaseRepository.updateStatus(purchase.id, state.receive(isComplete), transaction);
      const updated = await this.purchaseRepository.findByIdWithDetails(purchase.id, scope, transaction);

      if (!updated) {
        throw new HttpError(500, 'No fue posible recuperar la compra actualizada');
      }

      return updated;
    });
  }

  async closeWithShortage(purchaseId: string, user: AuthUser) {
    return this.closePurchase(purchaseId, user, 'shortage');
  }

  async closeComplete(purchaseId: string, user: AuthUser) {
    return this.closePurchase(purchaseId, user, 'complete');
  }

  private async closePurchase(purchaseId: string, user: AuthUser, mode: 'shortage' | 'complete') {
    const scope = getTenantScope(user);
    return sequelize.transaction(async (transaction: Transaction) => {
      const locked = await this.purchaseRepository.lockById(purchaseId, scope, transaction);
      if (!locked) throw new HttpError(404, 'Compra no encontrada');
      const purchase = await this.purchaseRepository.findByIdWithDetails(purchaseId, scope, transaction);
      if (!purchase) throw new HttpError(404, 'Compra no encontrada');

      const remaining = (purchase.details ?? []).reduce(
        (sum, detail) => sum + Math.max(0, Number(detail.quantity) - Number(detail.receivedQuantity ?? 0)),
        0,
      );
      let nextStatus: PurchaseStatus;
      if (mode === 'shortage') {
        if (remaining <= 0) throw new HttpError(409, 'No hay faltantes pendientes para cerrar esta compra.');
        nextStatus = getPurchaseState(purchase.status).closeWithShortage();
      } else {
        if (remaining > 0) {
          throw new HttpError(409, 'Primero debes recibir las cantidades pendientes o cerrar con faltante.');
        }
        nextStatus = getPurchaseState(purchase.status).close();
      }

      await this.purchaseRepository.updateStatus(purchase.id, nextStatus, transaction);
      const updated = await this.purchaseRepository.findByIdWithDetails(purchase.id, scope, transaction);
      if (!updated) throw new HttpError(500, 'No fue posible recuperar la compra actualizada');
      return updated;
    });
  }

  async cancelPurchase(purchaseId: string, user: AuthUser) {
    const scope = getTenantScope(user);
    return sequelize.transaction(async (transaction: Transaction) => {
      const locked = await this.purchaseRepository.lockById(purchaseId, scope, transaction);
      if (!locked) throw new HttpError(404, 'Compra no encontrada');
      const status = getPurchaseState(locked.status).cancel();
      await this.purchaseRepository.updateStatus(purchaseId, status, transaction);
      const updated = await this.purchaseRepository.findByIdWithDetails(purchaseId, scope, transaction);
      if (!updated) throw new HttpError(500, 'No fue posible recuperar la compra actualizada');
      return updated;
    });
  }

}
