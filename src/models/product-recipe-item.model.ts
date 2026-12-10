import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { Company } from './company.model';
import { Product } from './product.model';

@Table({
  tableName: 'product_recipe_item',
  timestamps: true,
  indexes: [{
    name: 'product_recipe_item_product_ingredient_uq',
    unique: true,
    fields: ['company_id', 'product_id', 'ingredient_product_id'],
  }],
})
export class ProductRecipeItem extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Company)
  @Column({ type: DataType.UUID, allowNull: false })
  declare companyId: string;

  @ForeignKey(() => Product)
  @Column({ type: DataType.UUID, allowNull: false })
  declare productId: string;

  @ForeignKey(() => Product)
  @Column({ type: DataType.UUID, allowNull: false })
  declare ingredientProductId: string;

  @Column({ type: DataType.DECIMAL(14, 3), allowNull: false })
  declare quantity: number;

  @BelongsTo(() => Product, { foreignKey: 'ingredientProductId', as: 'ingredient' })
  declare ingredient: Product;
}
