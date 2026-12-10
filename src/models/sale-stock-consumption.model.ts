import { Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { Product } from './product.model';
import { Sale } from './sale.model';

@Table({
  tableName: 'sale_stock_consumption',
  timestamps: true,
  indexes: [{ name: 'sale_stock_consumption_sale_product_uq', unique: true, fields: ['sale_id', 'product_id'] }],
})
export class SaleStockConsumption extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Sale)
  @Column({ type: DataType.UUID, allowNull: false })
  declare saleId: string;

  @ForeignKey(() => Product)
  @Column({ type: DataType.UUID, allowNull: false })
  declare productId: string;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: false })
  declare quantity: number;
}
