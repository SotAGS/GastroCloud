import { Op } from 'sequelize';
import { getEffectiveSubscriptionPlan } from './account-policy.service';
import { Company, Role, SubscriptionRequest, SupportActivity, User } from '../models';
import { sequelize } from '../config/database.config';
import { HttpError } from '../utils/http-error.util';
import { PREMIUM_TEST_AMOUNT_ARS } from './subscription-review.service';

export class SupportCompanyService {
  async listCompanies(homeCompanyId: string, sort = 'name') {
    const companies = await Company.findAll({
      where: { id: { [Op.ne]: homeCompanyId }, isSupportOperator: false },
      order: [['name', 'ASC']],
    });
    const companyIds = companies.map((company) => company.id);
    const users = companyIds.length ? await User.findAll({
      attributes: ['companyId', 'isActive', 'deletedAt'],
      where: { companyId: { [Op.in]: companyIds } },
      include: [{ model: Role, attributes: ['name'], required: true }],
      paranoid: false,
    }) : [];
    const requests = companyIds.length ? await SubscriptionRequest.findAll({
      attributes: ['id', 'companyId', 'status', 'amount', 'createdAt'],
      where: { companyId: { [Op.in]: companyIds } },
      order: [['createdAt', 'DESC']],
    }) : [];
    const counts = new Map<string, { activeEmployees: number; suspendedEmployees: number }>();
    const paymentStatus = new Map<string, string>();
    const approvedAmounts = new Map<string, { count: number; amount: number }>();
    for (const request of requests) {
      if (!paymentStatus.has(request.companyId)) paymentStatus.set(request.companyId, request.status);
      if (request.status === 'APPROVED') {
        const current = approvedAmounts.get(request.companyId) ?? { count: 0, amount: 0 };
        current.count += 1;
        current.amount += Number(request.amount);
        approvedAmounts.set(request.companyId, current);
      }
    }
    for (const user of users) {
      const role = (user.role?.name || '').trim().toUpperCase();
      if (!user.companyId || role === 'ADMIN') continue;
      const count = counts.get(user.companyId) ?? { activeEmployees: 0, suspendedEmployees: 0 };
      if (user.isActive && !user.deletedAt) count.activeEmployees += 1;
      else count.suspendedEmployees += 1;
      counts.set(user.companyId, count);
    }
    const result = companies.map((company) => ({
      id: company.id,
      name: company.name,
      isActive: company.isActive,
      subscriptionStatus: company.subscriptionStatus,
      plan: getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt),
      monthlyEstimate: company.isActive && getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt) === 'PREMIUM' ? 1 : 0,
      paymentStatus: paymentStatus.get(company.id) ?? 'NONE',
      approvedRequestCount: approvedAmounts.get(company.id)?.count ?? 0,
      approvedRequestAmount: approvedAmounts.get(company.id)?.amount ?? 0,
      premiumExpiresAt: company.premiumExpiresAt,
      ...(counts.get(company.id) ?? { activeEmployees: 0, suspendedEmployees: 0 }),
    }));
    if (sort === 'plan-asc' || sort === 'plan-desc') {
      const direction = sort === 'plan-asc' ? 1 : -1;
      result.sort((a, b) => direction * (a.plan.localeCompare(b.plan) || a.name.localeCompare(b.name)));
    } else if (sort === 'amount-asc' || sort === 'amount-desc') {
      const direction = sort === 'amount-asc' ? 1 : -1;
      result.sort((a, b) => direction * (a.approvedRequestAmount - b.approvedRequestAmount) || a.name.localeCompare(b.name));
    }
    return result;
  }

  async listEmployees(homeCompanyId: string, companyId: string) {
    const company = await Company.findOne({ where: { id: companyId, isSupportOperator: false } });
    if (!company || company.id === homeCompanyId) throw new HttpError(404, 'La empresa vinculada no está disponible.');
    const users = await User.findAll({
      attributes: ['id', 'fullName', 'isActive', 'deletedAt'],
      where: { companyId },
      include: [{ model: Role, attributes: ['name'], required: true }],
      order: [['fullName', 'ASC']],
      paranoid: false,
    });
    return {
      company: { id: company.id, name: company.name },
      employees: users
        .filter((user) => (user.role?.name || '').trim().toUpperCase() !== 'ADMIN')
        .map((user) => ({
          id: user.id,
          name: user.fullName,
          role: user.role.name,
          isActive: user.isActive && !user.deletedAt,
        })),
    };
  }

  async getRevenueReport(homeCompanyId: string, sort = 'name') {
    const companies = await this.listCompanies(homeCompanyId, sort);
    const activePremium = companies.filter((company) => company.isActive && company.plan === 'PREMIUM');
    return {
      companies,
      activePremiumCount: activePremium.length,
      estimatedMonthlyAmount: activePremium.length * PREMIUM_TEST_AMOUNT_ARS,
      approvedRequestCount: companies.reduce((sum, company) => sum + company.approvedRequestCount, 0),
      approvedRequestAmount: companies.reduce((sum, company) => sum + company.approvedRequestAmount, 0),
      pricePerPremium: PREMIUM_TEST_AMOUNT_ARS,
      rows: companies,
    };
  }

  async listPendingSubscriptionRequests() {
    const requests = await SubscriptionRequest.findAll({
      where: { status: 'PENDING' },
      include: [{ model: Company, attributes: ['id', 'name', 'subscriptionPlan', 'subscriptionStatus'], required: true, where: { isSupportOperator: false, isActive: true } }],
      order: [['createdAt', 'ASC']],
    });
    return requests;
  }

  async setCompanyStatus(homeCompanyId: string, companyId: string, actorId: string, isActive: boolean): Promise<void> {
    await sequelize.transaction(async (transaction) => {
      const company = await Company.findOne({
        where: { id: companyId, isSupportOperator: false },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!company || company.id === homeCompanyId) throw new HttpError(404, 'La empresa vinculada no está disponible.');
      if (company.isActive === isActive) {
        throw new HttpError(409, isActive ? 'La empresa ya está activa.' : 'La empresa ya está dada de baja.');
      }
      const actor = await User.findOne({ where: { id: actorId, companyId: homeCompanyId }, transaction });
      if (!actor) throw new HttpError(403, 'La cuenta de soporte ya no está disponible.');
      company.isActive = isActive;
      await company.save({ transaction });
      await SupportActivity.create({
        companyId: company.id,
        userId: actor.id,
        userName: actor.username,
        actorType: 'ADMIN_GC',
        method: 'POST',
        path: '/soporte/empresas/estado',
        action: isActive ? 'REACTIVACION_EMPRESA' : 'BAJA_EMPRESA',
      }, { transaction });
    });
  }
}
