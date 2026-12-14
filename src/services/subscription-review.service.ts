import { sequelize } from '../config/database.config';
import { SubscriptionPlan } from '../enums/subscription-plan.enum';
import { Company, SubscriptionRequest } from '../models';
import { AuthUser } from '../interfaces/auth-user.interface';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../utils/http-error.util';
import { getEffectiveSubscriptionPlan } from './account-policy.service';
import { requireCompanyAdministrator } from './company-administrator.service';

export const PREMIUM_TEST_AMOUNT_ARS = 1;
const PREMIUM_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export class SubscriptionReviewService {
  async listCompanyRequests(companyId: string) {
    return SubscriptionRequest.findAll({
      where: { companyId },
      order: [['createdAt', 'DESC']],
      limit: 20,
    });
  }

  async requestPremium(user: AuthUser): Promise<void> {
    const actor = await requireCompanyAdministrator(user);
    const company = actor.company;
    if (getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt) === SubscriptionPlan.PREMIUM) {
      throw new HttpError(409, 'La empresa ya tiene Premium activo.');
    }
    await sequelize.transaction(async (transaction) => {
      const lockedCompany = await Company.findOne({
        where: { id: actor.companyId, isActive: true, isSupportOperator: false },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!lockedCompany) throw new HttpError(404, 'La empresa no está activa.');
      const existing = await SubscriptionRequest.findOne({
        where: { companyId: actor.companyId, status: 'PENDING' },
        transaction,
      });
      if (existing) throw new HttpError(409, 'Ya hay una solicitud Premium pendiente de revisión por GastroCloud.');
      await SubscriptionRequest.create({
        id: randomUUID(),
        companyId: actor.companyId,
        requestedByUserId: actor.id,
        amount: PREMIUM_TEST_AMOUNT_ARS,
        currency: 'ARS',
        status: 'PENDING',
      }, { transaction });
    });
  }

  async review(companyId: string, requestId: string, reviewerId: string, decision: 'APPROVED' | 'REJECTED'): Promise<void> {
    await sequelize.transaction(async (transaction) => {
      const request = await SubscriptionRequest.findOne({
        where: { id: requestId, companyId, status: 'PENDING' },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!request) throw new HttpError(404, 'La solicitud pendiente no existe o ya fue revisada.');

      const company = await Company.findOne({
        where: { id: companyId, isActive: true, isSupportOperator: false },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!company) throw new HttpError(404, 'La empresa vinculada no está activa.');

      if (decision === 'APPROVED') {
        if (getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt) === SubscriptionPlan.PREMIUM) {
          throw new HttpError(409, 'La empresa ya tiene Premium activo. No se modificó la solicitud.');
        }
        company.subscriptionPlan = SubscriptionPlan.PREMIUM;
        company.subscriptionStatus = 'ACTIVE';
        company.premiumExpiresAt = new Date(Date.now() + PREMIUM_DURATION_MS);
        await company.save({ transaction });
      }

      request.status = decision;
      request.reviewedByUserId = reviewerId;
      request.reviewedAt = new Date();
      await request.save({ transaction });
    });
  }
}
