import { NextFunction, Request, Response } from 'express';
import { ReportService } from '../services/report.service';
import { parseDateRange } from '../utils/date-range.util';

export class ReportController {
  private readonly reportService = new ReportService();

  async index(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const dateRange = parseDateRange(req.query.from, req.query.to);
      const report = await this.reportService.getCompanyReport(req.session.user!, dateRange);
      res.render('reportes/index', { report, user: req.session.user, dateRange });
    } catch (error) {
      next(error);
    }
  }
}
