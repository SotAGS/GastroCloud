import { Includeable, Transaction } from 'sequelize';
import { Purchase, PurchaseDetail, Product, Supplier, User } from '../models';
import { CreatePurchaseDto } from '../interfaces/dto.interface';
import { PurchaseStatus } from '../enums/purchase-status.enum';
import { TenantScope } from '../utils/tenant-scope.util';
import { DateRangeFilter, dateOnlyDateWhere } from '../utils/date-range.util';

const purchaseIncludes = (companyId: string): Includeable[] => [
  { model: Supplier, where: { companyId }, required: false },
  { model: User, as: 'createdBy', where: { companyId }, required: false },
  {
    model: PurchaseDetail,
    as: 'details',
    include: [{ model: Product, where: { companyId }, required: false }],
  },
];

export class PurchaseRepository {
  async listAll(scope: TenantScope, dateRange?: DateRangeFilter): Promise<Purchase[]> {
    const where = {
      companyId: scope.companyId,
      ...(scope.localId ? { localId: scope.localId } : {}),
      ...(dateRange ? dateOnlyDateWhere(dateRange, 'purchaseDate') : {}),
    };
    return Purchase.findAll({
      where,
      include: purchaseIncludes(scope.companyId),
      order: [['purchaseDate', 'DESC'], ['createdAt', 'DESC']],
    });
  }

  async findByIdWithDetails(id: string, scope: TenantScope, transaction?: Transaction): Promise<Purchase | null> {
    return Purchase.findOne({
      where: {
        id,
        companyId: scope.companyId,
        ...(scope.localId ? { localId: scope.localId } : {}),
      },
      include: purchaseIncludes(scope.companyId),
      transaction,
    });
  }

  async lockById(id: string, scope: TenantScope, transaction: Transaction): Promise<Purchase | null> {
    return Purchase.findOne({
      where: {
        id,
        companyId: scope.companyId,
        ...(scope.localId ? { localId: scope.localId } : {}),
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  async createWithDetails(
    payload: CreatePurchaseDto,
    actorUserId: string,
    companyId: string,
    localId: string,
    purchaseNumber: string,
    subtotal: number,
    transaction: Transaction,
  ): Promise<Purchase> {
    const purchase = await Purchase.create(
      {
        supplierId: payload.supplierId,
        createdByUserId: actorUserId,
        companyId,
        localId,
        purchaseDate: payload.purchaseDate,
        observations: payload.observations ?? null,
        purchaseNumber,
        status: PurchaseStatus.PENDIENTE,
        subtotal,
        total: subtotal,
      },
      { transaction },
    );

    await PurchaseDetail.bulkCreate(
      payload.details.map((detail) => ({
        purchaseId: purchase.id,
        productId: detail.productId,
        quantity: detail.quantity,
        unitCost: detail.unitCost,
        lineTotal: Number((detail.quantity * detail.unitCost).toFixed(2)),
      })),
      { transaction },
    );

    return purchase;
  }

  async updateStatus(id: string, status: PurchaseStatus, transaction: Transaction): Promise<void> {
    const changes: { status: PurchaseStatus; receivedAt?: Date | null } = { status };
    if ([PurchaseStatus.COMPLETA, PurchaseStatus.RECIBIDA].includes(status)) {
      changes.receivedAt = new Date();
    } else if (status !== PurchaseStatus.CERRADA) {
      changes.receivedAt = null;
    }
    await Purchase.update(
      changes,
      { where: { id }, transaction },
    );
  }
}
