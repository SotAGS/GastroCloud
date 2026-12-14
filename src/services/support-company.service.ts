import { Op } from 'sequelize';
import { DateRangeFilter, timestampDateWhere } from '../utils/date-range.util';
import { getEffectiveSubscriptionPlan } from './account-policy.service';
import { Company, Role, SubscriptionRequest, User } from '../models';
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
    const counts = new Map<string, { activeEmployees: number; suspendedEmployees: number }>();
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
      premiumExpiresAt: company.premiumExpiresAt,
      ...(counts.get(company.id) ?? { activeEmployees: 0, suspendedEmployees: 0 }),
    }));
    if (sort === 'plan-asc' || sort === 'plan-desc') {
      const direction = sort === 'plan-asc' ? 1 : -1;
      result.sort((a, b) => direction * (a.plan.localeCompare(b.plan) || a.name.localeCompare(b.name)));
    } else if (sort === 'amount-asc' || sort === 'amount-desc') {
      const direction = sort === 'amount-asc' ? 1 : -1;
      result.sort((a, b) => direction * (a.monthlyEstimate - b.monthlyEstimate) || a.name.localeCompare(b.name));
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

  async getRevenueReport(homeCompanyId: string, dateRange: DateRangeFilter, sort = 'name') {
    const companies = await this.listCompanies(homeCompanyId, sort);
    const companyIds = companies.map((company) => company.id);
    const reviewedAtBounds = timestampDateWhere(dateRange, 'reviewedAt').reviewedAt ?? {};
    const requests = companyIds.length ? await SubscriptionRequest.findAll({
      where: {
        companyId: { [Op.in]: companyIds },
        status: 'APPROVED',
        reviewedAt: { [Op.not]: null, ...reviewedAtBounds },
      },
      include: [{ model: Company, attributes: ['name'], required: true }],
      order: [['reviewedAt', 'DESC']],
    }) : [];
    const approvedCountByCompany = new Map<string, number>();
    let approvedAmount = 0;
    for (const request of requests) {
      approvedCountByCompany.set(request.companyId, (approvedCountByCompany.get(request.companyId) ?? 0) + 1);
      approvedAmount += Number(request.amount);
    }
    const activePremium = companies.filter((company) => company.isActive && company.plan === 'PREMIUM');
    return {
      companies,
      activePremiumCount: activePremium.length,
      estimatedMonthlyAmount: activePremium.length * PREMIUM_TEST_AMOUNT_ARS,
      approvedRequestCount: requests.length,
      approvedRequestAmount: approvedAmount,
      pricePerPremium: PREMIUM_TEST_AMOUNT_ARS,
      dateRange,
      rows: companies.map((company) => ({
        ...company,
        approvedRequestCount: approvedCountByCompany.get(company.id) ?? 0,
        approvedRequestAmount: requests.filter((request) => request.companyId === company.id).reduce((sum, request) => sum + Number(request.amount), 0),
      })),
      requests: requests.map((request) => ({
        companyName: request.company.name,
        reviewedAt: request.reviewedAt,
        amount: Number(request.amount),
      })),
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
}
