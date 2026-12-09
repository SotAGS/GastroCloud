import { Table, Model, Column, DataType } from 'sequelize-typescript';

@Table({ tableName: 'audit_event', timestamps: true, updatedAt: false })
export class AuditEvent extends Model {
  @Column({ type: DataType.UUID, primaryKey: true, defaultValue: DataType.UUIDV4 })
  declare id: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare companyId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare userId: string;

  @Column({ type: DataType.STRING(120), allowNull: false })
  declare userName: string;

  @Column({ type: DataType.UUID, allowNull: true })
  declare localId: string | null;

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare eventType: string;

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare details: string | null;

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date;
}
