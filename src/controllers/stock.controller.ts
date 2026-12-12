import { NextFunction, Request, Response } from 'express';
import { StockService } from '../services/stock.service';
import { getTenantScope } from '../utils/tenant-scope.util';
import { parseDateRange } from '../utils/date-range.util';

export class StockController {
  private readonly stockService = new StockService();

  async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const dateRange = parseDateRange(req.query.from, req.query.to);
      const stockItems = await this.stockService.listCurrentStock(getTenantScope(req.session.user), dateRange);
      res.render('stock/index', {
        stockItems,
        user: req.session.user,
        dateRange,
      });
    } catch (error) {
      next(error);
    }
  }

  async updateMinimum(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.stockService.updateMinimumQuantity(
        String(req.params.id),
        Number(req.body.minimumQuantity),
        req.session.user!,
      );
      res.redirect('/stock');
    } catch (error) {
      next(error);
    }
  }
}
