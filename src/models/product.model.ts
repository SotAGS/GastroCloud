import {
  Table,
  Model,
  Column,
  DataType,
  ForeignKey,
  BelongsTo,
  HasMany,
} from 'sequelize-typescript';
import { Op } from 'sequelize';
import { Category } from './category.model';
import { Stock } from './stock.model';
import { PurchaseDetail } from './purchase-detail.model';
import { InventoryMovement } from './inventory-movement.model';
import { Company } from './company.model';
import { Local } from './local.model';
import { Supplier } from './supplier.model';
import { ProductType } from '../enums/product-type.enum';

@Table({
  tableName: 'product',
  timestamps: true,
  paranoid: true,
  indexes: [
    { name: 'product_company_sku_uq', unique: true, fields: ['company_id', 'sku'], where: { local_id: { [Op.ne]: null } } },
    { name: 'product_company_name_normalized_uq', unique: true, fields: ['company_id', 'name_normalized'], where: { local_id: { [Op.ne]: null } } },
  ],
})
export class Product extends Model {
  declare hasRecipe?: boolean;
  declare canBePermanentlyDeleted?: boolean;

  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Category)
  @Column({ type: DataType.UUID, allowNull: true })
  declare categoryId: string | null;

  @ForeignKey(() => Supplier)
  @Column({ type: DataType.UUID, allowNull: true })
  declare supplierId: string | null;

  @ForeignKey(() => Company)
  @Column({ type: DataType.UUID, allowNull: true })
  declare companyId: string | null;

  @ForeignKey(() => Local)
  @Column({ type: DataType.UUID, allowNull: true })
  declare localId: string | null;

  @Column({ type: DataType.STRING(40), allowNull: true })
  declare sku: string | null;

  @Column({ type: DataType.STRING(120), allowNull: false })
  declare name: string;

  @Column({ type: DataType.STRING(120), allowNull: false })
  declare nameNormalized: string;

  @Column({ type: DataType.STRING(300), allowNull: true })
  declare description: string | null;

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare unit: string;

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: ProductType.PRODUCT })
  declare productType: ProductType;

  @Column({ type: DataType.DECIMAL(14, 2), allowNull: false, defaultValue: 0 })
  declare salePrice: number;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare isActive: boolean;

  @BelongsTo(() => Category)
  declare category: Category | null;

  @BelongsTo(() => Supplier)
  declare supplier: Supplier | null;

  @BelongsTo(() => Company)
  declare company: Company | null;

  @BelongsTo(() => Local)
  declare local: Local | null;

  @HasMany(() => Stock)
  declare stocks: Stock[];

  @HasMany(() => PurchaseDetail)
  declare purchaseDetails: PurchaseDetail[];

  @HasMany(() => InventoryMovement)
  declare inventoryMovements: InventoryMovement[];
}
