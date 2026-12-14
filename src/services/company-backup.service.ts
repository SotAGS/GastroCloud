import { Op, Transaction } from 'sequelize';
import { sequelize } from '../config/database.config';
import { AuthUser } from '../interfaces/auth-user.interface';
import {
  Category,
  CompanyBackup,
  InventoryMovement,
  Local,
  Product,
  ProductRecipeItem,
  Purchase,
  PurchaseDetail,
  Sale,
  SaleDetail,
  SaleStockConsumption,
  Stock,
  Supplier,
} from '../models';
import { HttpError } from '../utils/http-error.util';
import { getTenantScope } from '../utils/tenant-scope.util';
import { DateRangeFilter, timestampDateWhere } from '../utils/date-range.util';

const SNAPSHOT_VERSION = 1;

type BackupTables = {
  categories: Record<string, unknown>[];
  suppliers: Record<string, unknown>[];
  products: Record<string, unknown>[];
  stocks: Record<string, unknown>[];
  inventoryMovements: Record<string, unknown>[];
  purchases: Record<string, unknown>[];
  purchaseDetails: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  saleDetails: Record<string, unknown>[];
  productRecipeItems: Record<string, unknown>[];
  saleStockConsumptions: Record<string, unknown>[];
};

interface BackupSnapshot {
  schemaVersion: number;
  companyId: string;
  createdAt: string;
  tables: BackupTables;
}

const plainRows = (rows: Array<{ get(options: { plain: true }): unknown }>): Record<string, unknown>[] =>
  rows.map((row) => row.get({ plain: true }) as Record<string, unknown>);

const idList = (rows: Record<string, unknown>[], key = 'id'): string[] =>
  rows.map((row) => String(row[key]));

const countsFor = (tables: BackupTables): Record<string, number> =>
  Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.length]));

export class CompanyBackupService {
  async listBackups(user: AuthUser, dateRange?: DateRangeFilter) {
    const { companyId } = getTenantScope(user);
    return CompanyBackup.findAll({
      where: { companyId, ...(dateRange ? timestampDateWhere(dateRange, 'createdAt') : {}) },
      attributes: ['id', 'name', 'kind', 'createdByName', 'counts', 'createdAt'],
      order: [['createdAt', 'DESC']],
    });
  }

  async createBackup(user: AuthUser, name: string) {
    const normalizedName = name.trim();
    if (!normalizedName || normalizedName.length > 120) {
      throw new HttpError(400, 'Escribe un nombre de hasta 120 caracteres para el backup.');
    }
    const { companyId } = getTenantScope(user);
    return sequelize.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
      (transaction) => this.createSnapshot(user, companyId, 'MANUAL', normalizedName, transaction),
    );
  }

  async clearCompanyData(user: AuthUser): Promise<{ backupId: string; counts: Record<string, number> }> {
    const { companyId } = getTenantScope(user);
    return sequelize.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE },
      async (transaction) => {
        const backup = await this.createSnapshot(user, companyId, 'PRE_DELETE', 'Resguardo automático antes de borrar datos', transaction);
        await this.clearOperationalData(companyId, transaction);
        return { backupId: backup.id, counts: backup.counts };
      },
    );
  }

  async restoreBackup(user: AuthUser, backupId: string): Promise<{ restoredCounts: Record<string, number>; safetyBackupId: string | null }> {
    const { companyId } = getTenantScope(user);
    return sequelize.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.SERIALIZABLE },
      async (transaction) => {
        const selectedBackup = await CompanyBackup.findOne({
          where: { id: backupId, companyId },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!selectedBackup) throw new HttpError(404, 'No se encontró ese backup dentro de esta empresa.');

        const snapshot = this.readSnapshot(selectedBackup.data, companyId);
        const currentSnapshot = await this.readOperationalData(companyId, transaction);
        const currentCounts = countsFor(currentSnapshot);
        const hasCurrentData = Object.values(currentCounts).some((count) => count > 0);
        const safetyBackup = hasCurrentData
          ? await this.saveSnapshot(user, companyId, 'PRE_RESTORE', 'Resguardo automático antes de recuperar datos', currentSnapshot, transaction)
          : null;

        await this.clearOperationalData(companyId, transaction);
        await this.insertSnapshotTables(snapshot.tables, transaction);

        return { restoredCounts: countsFor(snapshot.tables), safetyBackupId: safetyBackup?.id ?? null };
      },
    );
  }

  private async createSnapshot(
    user: AuthUser,
    companyId: string,
    kind: 'MANUAL' | 'PRE_DELETE' | 'PRE_RESTORE',
    name: string,
    transaction: Transaction,
  ) {
    const tables = await this.readOperationalData(companyId, transaction);
    return this.saveSnapshot(user, companyId, kind, name, tables, transaction);
  }

  private async saveSnapshot(
    user: AuthUser,
    companyId: string,
    kind: 'MANUAL' | 'PRE_DELETE' | 'PRE_RESTORE',
    name: string,
    tables: BackupTables,
    transaction: Transaction,
  ) {
    const snapshot: BackupSnapshot = {
      schemaVersion: SNAPSHOT_VERSION,
      companyId,
      createdAt: new Date().toISOString(),
      tables,
    };
    return CompanyBackup.create(
      {
        companyId,
        createdByUserId: user.id,
        createdByName: user.fullName,
        name,
        kind,
        counts: countsFor(tables),
        data: snapshot as unknown as Record<string, unknown>,
      },
      { transaction },
    );
  }

  private async readOperationalData(companyId: string, transaction: Transaction): Promise<BackupTables> {
    const [locals, categories, suppliers, products, purchases, sales, recipes] = await Promise.all([
      Local.findAll({ where: { companyId }, attributes: ['id'], paranoid: false, transaction }),
      Category.findAll({ where: { companyId }, paranoid: false, transaction }),
      Supplier.findAll({ where: { companyId }, paranoid: false, transaction }),
      Product.findAll({ where: { companyId }, paranoid: false, transaction }),
      Purchase.findAll({ where: { companyId }, transaction }),
      Sale.findAll({ where: { companyId }, transaction }),
      ProductRecipeItem.findAll({ where: { companyId }, transaction }),
    ]);

    const localIds = locals.map((local) => local.id);
    const localIdSet = new Set(localIds);
    this.ensureLocalOwnership('categorías', plainRows(categories), localIdSet);
    this.ensureLocalOwnership('productos', plainRows(products), localIdSet);
    this.ensureLocalOwnership('compras', plainRows(purchases), localIdSet);
    this.ensureLocalOwnership('ventas', plainRows(sales), localIdSet, true);
    const productIds = products.map((product) => product.id);
    const purchaseIds = purchases.map((purchase) => purchase.id);
    const saleIds = sales.map((sale) => sale.id);
    const stockScope = [
      ...(localIds.length ? [{ localId: { [Op.in]: localIds } }] : []),
      ...(productIds.length ? [{ productId: { [Op.in]: productIds } }] : []),
    ];
    const stockRows = stockScope.length
      ? await Stock.findAll({
          where: { [Op.or]: stockScope },
          include: [{
            association: 'product',
            where: { [Op.or]: [{ companyId }, { companyId: null }] },
            required: true,
            paranoid: false,
          }],
          transaction,
        })
      : [];
    this.ensureLocalOwnership('stock', plainRows(stockRows), localIdSet);
    const stockIds = stockRows.map((stock) => stock.id);
    const movementConditions = [
      ...(stockIds.length ? [{ stockId: { [Op.in]: stockIds } }] : []),
      ...(productIds.length ? [{ productId: { [Op.in]: productIds } }] : []),
    ];
    const [movements, purchaseDetails, saleDetails, consumptions] = await Promise.all([
      movementConditions.length
        ? InventoryMovement.findAll({ where: { [Op.or]: movementConditions }, transaction })
        : Promise.resolve([]),
      purchaseIds.length ? PurchaseDetail.findAll({ where: { purchaseId: { [Op.in]: purchaseIds } }, transaction }) : Promise.resolve([]),
      saleIds.length ? SaleDetail.findAll({ where: { saleId: { [Op.in]: saleIds } }, transaction }) : Promise.resolve([]),
      saleIds.length ? SaleStockConsumption.findAll({ where: { saleId: { [Op.in]: saleIds } }, transaction }) : Promise.resolve([]),
    ]);
    const stockIdSet = new Set(stockIds);
    if (plainRows(movements).some((movement) => !stockIdSet.has(String(movement.stockId)))) {
      throw new HttpError(409, 'No se puede crear o recuperar un backup: hay movimientos vinculados al stock de otra empresa.');
    }

    return {
      categories: plainRows(categories),
      suppliers: plainRows(suppliers),
      products: plainRows(products),
      stocks: plainRows(stockRows),
      inventoryMovements: plainRows(movements),
      purchases: plainRows(purchases),
      purchaseDetails: plainRows(purchaseDetails),
      sales: plainRows(sales),
      saleDetails: plainRows(saleDetails),
      productRecipeItems: plainRows(recipes),
      saleStockConsumptions: plainRows(consumptions),
    };
  }

  private ensureLocalOwnership(
    tableName: string,
    rows: Record<string, unknown>[],
    companyLocalIds: Set<string>,
    localRequired = false,
  ): void {
    if (rows.some((row) => {
      const localId = row.localId;
      return (localRequired && !localId) || (localId != null && !companyLocalIds.has(String(localId)));
    })) {
      throw new HttpError(409, `No se puede crear o recuperar un backup: hay datos de ${tableName} vinculados a otra sucursal.`);
    }
  }

  private async clearOperationalData(companyId: string, transaction: Transaction): Promise<void> {
    const current = await this.readOperationalData(companyId, transaction);
    const productIds = idList(current.products);
    const stockIds = idList(current.stocks);
    const purchaseIds = idList(current.purchases);
    const saleIds = idList(current.sales);

    if (saleIds.length) {
      await SaleStockConsumption.destroy({ where: { saleId: { [Op.in]: saleIds } }, transaction });
      await SaleDetail.destroy({ where: { saleId: { [Op.in]: saleIds } }, transaction });
    }
    if (purchaseIds.length) {
      await PurchaseDetail.destroy({ where: { purchaseId: { [Op.in]: purchaseIds } }, transaction });
    }

    const movementConditions = [
      ...(stockIds.length ? [{ stockId: { [Op.in]: stockIds } }] : []),
      ...(productIds.length ? [{ productId: { [Op.in]: productIds } }] : []),
    ];
    if (movementConditions.length) {
      await InventoryMovement.destroy({ where: { [Op.or]: movementConditions }, transaction });
    }
    if (stockIds.length) await Stock.destroy({ where: { id: { [Op.in]: stockIds } }, transaction });
    if (saleIds.length) await Sale.destroy({ where: { id: { [Op.in]: saleIds } }, transaction });
    if (purchaseIds.length) await Purchase.destroy({ where: { id: { [Op.in]: purchaseIds } }, transaction });

    await ProductRecipeItem.destroy({ where: { companyId }, transaction });
    await Product.destroy({ where: { companyId }, force: true, transaction });
    await Category.destroy({ where: { companyId }, force: true, transaction });
    await Supplier.destroy({ where: { companyId }, force: true, transaction });
  }

  private readSnapshot(value: Record<string, unknown>, expectedCompanyId: string): BackupSnapshot {
    const snapshot = value as unknown as BackupSnapshot;
    const tableNames: Array<keyof BackupTables> = [
      'categories', 'suppliers', 'products', 'stocks', 'inventoryMovements', 'purchases',
      'purchaseDetails', 'sales', 'saleDetails', 'productRecipeItems', 'saleStockConsumptions',
    ];
    if (!snapshot || snapshot.schemaVersion !== SNAPSHOT_VERSION || snapshot.companyId !== expectedCompanyId || !snapshot.tables) {
      throw new HttpError(409, 'Este backup no es válido para esta empresa o usa un formato no compatible.');
    }
    for (const tableName of tableNames) {
      const rows = snapshot.tables[tableName];
      if (!Array.isArray(rows)) throw new HttpError(409, 'El backup está incompleto y no se puede recuperar.');
      if (['categories', 'suppliers', 'products', 'purchases', 'sales', 'productRecipeItems'].includes(tableName)) {
        if (rows.some((row) => row.companyId !== expectedCompanyId)) {
          throw new HttpError(409, 'El backup contiene datos que no pertenecen a esta empresa.');
        }
      }
    }
    return snapshot;
  }

  private async insertSnapshotTables(tables: BackupTables, transaction: Transaction): Promise<void> {
    const insert = async (model: any, rows: Record<string, unknown>[]): Promise<void> => {
      if (rows.length) await model.bulkCreate(rows as never[], { transaction, validate: true });
    };
    await insert(Category, tables.categories);
    await insert(Supplier, tables.suppliers);
    await insert(Product, tables.products);
    await insert(Stock, tables.stocks);
    await insert(Purchase, tables.purchases);
    await insert(PurchaseDetail, tables.purchaseDetails);
    await insert(Sale, tables.sales);
    await insert(SaleDetail, tables.saleDetails);
    await insert(ProductRecipeItem, tables.productRecipeItems);
    await insert(SaleStockConsumption, tables.saleStockConsumptions);
    await insert(InventoryMovement, tables.inventoryMovements);
  }
}
