import { NextFunction, Request, Response } from 'express';
import { CompanyBackupService } from '../services/company-backup.service';
import { HttpError } from '../utils/http-error.util';
import { parseDateRange } from '../utils/date-range.util';

export class CompanyBackupController {
  private readonly backupService = new CompanyBackupService();

  async index(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.renderPage(req, res);
    } catch (error) { next(error); }
  }

  async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const backup = await this.backupService.createBackup(req.session.user!, String(req.body.name ?? ''));
      res.redirect(`/backups?estado=creado&backup=${encodeURIComponent(backup.id)}`);
    } catch (error) { await this.renderError(req, res, error, next); }
  }

  async clearData(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.backupService.clearCompanyData(req.session.user!);
      res.redirect(`/backups?estado=borrado&backup=${encodeURIComponent(result.backupId)}`);
    } catch (error) { await this.renderError(req, res, error, next); }
  }

  async restore(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await this.backupService.restoreBackup(req.session.user!, String(req.params.id));
      const status = result.safetyBackupId ? 'recuperado-con-resguardo' : 'recuperado';
      res.redirect(`/backups?estado=${status}`);
    } catch (error) { await this.renderError(req, res, error, next); }
  }

  private async renderError(req: Request, res: Response, error: unknown, next: NextFunction): Promise<void> {
    if (!(error instanceof HttpError)) { next(error); return; }
    try { await this.renderPage(req, res, error.statusCode, error.message); } catch (renderError) { next(renderError); }
  }

  private async renderPage(req: Request, res: Response, statusCode = 200, error: string | null = null): Promise<void> {
    const user = req.session.user!;
    const dateRange = parseDateRange(req.query.from, req.query.to);
    const backups = await this.backupService.listBackups(user, dateRange);
    const messages: Record<string, string> = {
      creado: 'Backup creado y guardado en la lista.',
      borrado: 'Se creó un backup automático y se borraron los datos operativos de esta empresa.',
      recuperado: 'Los datos del backup se recuperaron correctamente.',
      'recuperado-con-resguardo': 'Los datos se recuperaron. También se guardó un backup previo de los datos que había antes.',
    };
    const state = String(req.query.estado ?? '');
    res.status(statusCode).render('backups/index', {
      user,
      backups,
      error,
      notice: messages[state] ?? null,
      dateRange,
    });
  }
}
