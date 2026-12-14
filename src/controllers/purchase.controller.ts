import { NextFunction, Request, Response } from 'express';
import { PurchaseService } from '../services/purchase.service';
import { CatalogService } from '../services/catalog.service';
import { HttpError } from '../utils/http-error.util';
import { AuthUser } from '../interfaces/auth-user.interface';
import { parseDateRange } from '../utils/date-range.util';

export class PurchaseController {
  private readonly purchaseService = new PurchaseService();
  private readonly catalogService = new CatalogService();

  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const dateRange = parseDateRange(req.query.from, req.query.to);
      const purchases = await this.purchaseService.listPurchases(req.session.user!, dateRange);
      const rawCreatedCount = Number(req.query.creadas);
      const createdCount = Number.isInteger(rawCreatedCount) && rawCreatedCount > 0 && rawCreatedCount <= 100 ? rawCreatedCount : 0;
      res.render('compras/index', { purchases, user: req.session.user, dateRange, createdCount });
    } catch (error) {
      next(error);
    }
  }

  async newForm(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { suppliers, products } = await this.catalogService.getPurchaseFormData(req.session.user!);
      res.render('compras/new', { user: req.session.user, suppliers, products });
    } catch (error) {
      next(error);
    }
  }

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const purchases = await this.purchaseService.createPurchasesFromCart(req.body, req.session.user!);
      res.redirect(`/compras?creadas=${purchases.length}`);
    } catch (error) {
      next(error);
    }
  }

  async show(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const purchaseId = String(req.params.id);
      const purchase = await this.purchaseService.getById(purchaseId, req.session.user!);
      res.render('compras/show', { purchase, user: req.session.user, actionError: null });
    } catch (error) {
      next(error);
    }
  }

  async markReceived(req: Request, res: Response, next: NextFunction): Promise<void> {
    const rawQuantities = req.body.receivedQuantities;
    const quantities = rawQuantities && typeof rawQuantities === 'object' && !Array.isArray(rawQuantities)
      ? rawQuantities as Record<string, string>
      : undefined;
    await this.runPurchaseAction(req, res, next, (id, user) =>
      this.purchaseService.receivePurchase(id, quantities, user));
  }

  async closeWithShortage(req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.runPurchaseAction(req, res, next, (id, user) => this.purchaseService.closeWithShortage(id, user));
  }

  async closeComplete(req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.runPurchaseAction(req, res, next, (id, user) => this.purchaseService.closeComplete(id, user));
  }

  async markCancelled(req: Request, res: Response, next: NextFunction): Promise<void> {
    await this.runPurchaseAction(req, res, next, (id, user) => this.purchaseService.cancelPurchase(id, user));
  }

  private async runPurchaseAction(
    req: Request,
    res: Response,
    next: NextFunction,
    action: (purchaseId: string, user: AuthUser) => Promise<unknown>,
  ): Promise<void> {
    const purchaseId = String(req.params.id);
    try {
      await action(purchaseId, req.session.user!);
      res.redirect(`/compras/${purchaseId}`);
    } catch (error) {
      if (error instanceof HttpError && error.statusCode < 500) {
        try {
          const purchase = await this.purchaseService.getById(purchaseId, req.session.user!);
          res.status(error.statusCode).render('compras/show', {
            purchase,
            user: req.session.user,
            actionError: error.message,
          });
        } catch (loadError) {
          next(loadError);
        }
        return;
      }
      next(error);
    }
  }
}
