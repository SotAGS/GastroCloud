import { Column, DataType, Model, Table } from 'sequelize-typescript';

export type CompanyBackupKind = 'MANUAL' | 'PRE_DELETE' | 'PRE_RESTORE';

@Table({
  tableName: 'company_backup',
  timestamps: true,
  updatedAt: false,
  indexes: [{ name: 'company_backup_company_created_idx', fields: ['company_id', 'created_at'] }],
})
export class CompanyBackup extends Model {
  @Column({ type: DataType.UUID, defaultValue: DataType.UUIDV4, primaryKey: true })
  declare id: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare companyId: string;

  @Column({ type: DataType.UUID, allowNull: false })
  declare createdByUserId: string;

  @Column({ type: DataType.STRING(120), allowNull: false })
  declare createdByName: string;

  @Column({ type: DataType.STRING(120), allowNull: false, defaultValue: 'Backup' })
  declare name: string;

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare kind: CompanyBackupKind;

  @Column({ type: DataType.JSONB, allowNull: false })
  declare counts: Record<string, number>;

  @Column({ type: DataType.JSONB, allowNull: false })
  declare data: Record<string, unknown>;

  declare createdAt: Date;
}
