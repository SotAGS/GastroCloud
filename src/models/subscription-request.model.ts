import { BelongsTo, Column, DataType, ForeignKey, Model, Table } from 'sequelize-typescript';
import { Company } from './company.model';

@Table({ tableName: 'subscription_request', timestamps: true })
export class SubscriptionRequest extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @ForeignKey(() => Company)
  @Column({ type: DataType.UUID, allowNull: false })
  declare companyId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare requestedByUserId: string;

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false, defaultValue: 1 })
  declare amount: string;

  @Column({ type: DataType.STRING(3), allowNull: false, defaultValue: 'ARS' })
  declare currency: string;

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'PENDING' })
  declare status: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare reviewedByUserId: string | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare reviewedAt: Date | null;

  @BelongsTo(() => Company)
  declare company: Company;
}
