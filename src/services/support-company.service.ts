import { Op } from 'sequelize';
import { DateRangeFilter, timestampDateWhere } from '../utils/date-range.util';
import { getEffectiveSubscriptionPlan } from './account-policy.service';
import { Company, PaymentAttempt, Role, User } from '../models';
import { HttpError } from '../utils/http-error.util';

export const PREMIUM_TEST_PRICE_ARS = 1;

export class SupportCompanyService {
  async listCompanies(homeCompanyId: string) {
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
    return companies.map((company) => ({
      id: company.id,
      name: company.name,
      isActive: company.isActive,
      subscriptionStatus: company.subscriptionStatus,
      plan: getEffectiveSubscriptionPlan(company.subscriptionPlan, company.subscriptionStatus, company.premiumExpiresAt),
      premiumExpiresAt: company.premiumExpiresAt,
      ...(counts.get(company.id) ?? { activeEmployees: 0, suspendedEmployees: 0 }),
    }));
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

  async getRevenueReport(homeCompanyId: string, dateRange: DateRangeFilter) {
    const companies = await this.listCompanies(homeCompanyId);
    const companyIds = companies.map((company) => company.id);
    const paidAtBounds = timestampDateWhere(dateRange, 'paidAt').paidAt ?? {};
    const attempts = companyIds.length ? await PaymentAttempt.findAll({
      where: {
        companyId: { [Op.in]: companyIds },
        status: 'APPROVED',
        paidAt: { [Op.not]: null, ...paidAtBounds },
      },
      include: [{ model: Company, attributes: ['name'], required: true }],
      order: [['paidAt', 'DESC']],
    }) : [];
    const paidCountByCompany = new Map<string, number>();
    for (const attempt of attempts) paidCountByCompany.set(attempt.companyId, (paidCountByCompany.get(attempt.companyId) ?? 0) + 1);
    const activePremium = companies.filter((company) => company.isActive && company.plan === 'PREMIUM');
    return {
      companies,
      activePremiumCount: activePremium.length,
      estimatedMonthlyAmount: activePremium.length * PREMIUM_TEST_PRICE_ARS,
      testPaymentCount: attempts.length,
      testPaymentAmount: attempts.length * PREMIUM_TEST_PRICE_ARS,
      pricePerPremium: PREMIUM_TEST_PRICE_ARS,
      dateRange,
      rows: companies.map((company) => ({
        ...company,
        testPaymentCount: paidCountByCompany.get(company.id) ?? 0,
        testPaymentAmount: (paidCountByCompany.get(company.id) ?? 0) * PREMIUM_TEST_PRICE_ARS,
      })),
      payments: attempts.map((attempt) => ({
        companyName: attempt.company.name,
        paidAt: attempt.paidAt,
        amount: PREMIUM_TEST_PRICE_ARS,
      })),
    };
  }
}
