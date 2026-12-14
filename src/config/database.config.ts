import { Sequelize } from 'sequelize-typescript';
import { env, isProduction } from './env.config';
import { Role } from '../models/role.model';
import { RolePermission } from '../models/role-permission.model';
import { User } from '../models/user.model';
import { Company } from '../models/company.model';
import { Local } from '../models/local.model';
import { Category } from '../models/category.model';
import { Product } from '../models/product.model';
import { ProductRecipeItem } from '../models/product-recipe-item.model';
import { Supplier } from '../models/supplier.model';
import { Purchase } from '../models/purchase.model';
import { PurchaseDetail } from '../models/purchase-detail.model';
import { Stock } from '../models/stock.model';
import { InventoryMovement } from '../models/inventory-movement.model';
import { Sale } from '../models/sale.model';
import { SaleDetail } from '../models/sale-detail.model';
import { SaleStockConsumption } from '../models/sale-stock-consumption.model';
import { SupportAccount } from '../models/support-account.model';
import { SupportActivity } from '../models/support-activity.model';
import { PaymentAttempt } from '../models/payment-attempt.model';
import { AuditEvent } from '../models/audit-event.model';
import { CompanyBackup } from '../models/company-backup.model';
import { SubscriptionRequest } from '../models/subscription-request.model';

export const sequelize = new Sequelize({
  dialect: 'postgres',
  host: env.db.host,
  port: env.db.port,
  database: env.db.database,
  username: env.db.username,
  password: env.db.password,
  logging: false,
  dialectOptions: env.db.ssl
    ? {
        ssl: {
          require: true,
          rejectUnauthorized: false,
        },
      }
    : {},
  models: [
    Role,
    RolePermission,
    Company,
    Local,
    User,
    Category,
    Product,
    ProductRecipeItem,
    Supplier,
    Purchase,
    PurchaseDetail,
    Stock,
    InventoryMovement,
    Sale,
    SaleDetail,
    SaleStockConsumption,
    SupportAccount,
    SupportActivity,
    PaymentAttempt,
    AuditEvent,
    CompanyBackup,
    SubscriptionRequest,
  ],
  define: {
    underscored: true,
    paranoid: false,
    freezeTableName: true,
  },
});

export const connectDatabase = async (): Promise<void> => {
  await sequelize.authenticate();
  if (!isProduction) {
    await sequelize.sync({ alter: false });
  }
};
