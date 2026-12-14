import { AuthUser } from '../../interfaces/auth-user.interface';

declare module 'express-session' {
  interface SessionData {
    user?: AuthUser;
    aiPendingSale?: {
      id: string;
      companyId: string;
      userId: string;
      localId: string;
      productId: string;
      productName: string;
      unit: string;
      quantity: number;
      unitPrice: number;
      estimatedTotal: number;
      createdAt: number;
    };
    support?: {
      homeCompanyId: string;
      homeLocalId: string;
      targetCompanyId: string | null;
      canManageSupport: boolean;
      mustChangePassword: boolean;
    };
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};