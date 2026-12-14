import { NextFunction, Request, Response } from 'express';
import { ReportService } from '../services/report.service';
import { parseDateRange } from '../utils/date-range.util';
import { ReportExportService } from '../services/report-export.service';
import { HttpError } from '../utils/http-error.util';

export const REPORT_CARDS = [
  { slug: 'ventas-mensuales', title: 'Ventas por mes', description: 'Consulta las ventas mensuales y el total del período.' },
  { slug: 'productos-mas-vendidos', title: 'Productos más vendidos', description: 'Identifica los productos con más unidades vendidas.' },
  { slug: 'ventas-recientes', title: 'Ventas del período', description: 'Revisa las últimas ventas registradas.' },
  { slug: 'stock-periodo', title: 'Existencias de la empresa', description: 'Consulta el stock inicial, sus cambios y el stock final.' },
  { slug: 'stock-bajo', title: 'Estado del stock de insumos', description: 'Distingue insumos con stock correcto, cercano al mínimo o en alerta.' },
  { slug: 'movimientos-stock', title: 'Movimientos de stock', description: 'Consulta entradas, salidas y ajustes.' },
  { slug: 'compras-proveedor', title: 'Compras por proveedor', description: 'Compara pedidos e importes recibidos.' },
  { slug: 'entregas-proveedores', title: 'Cumplimiento de proveedores', description: 'Compara cuántos pedidos fueron completos, parciales o quedaron sin entregar.' },
  { slug: 'auditoria', title: 'Auditoría de accesos', description: 'Revisa ingresos y egresos de los usuarios.' },
  { slug: 'soporte', title: 'Actividad de soporte', description: 'Consulta acciones registradas para soporte.' },
];

export class ReportController {
  private readonly reportService = new ReportService();

  async index(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.render('reportes/index', { reports: REPORT_CARDS, user: req.session.user });
    } catch (error) {
      next(error);
    }
  }

  async detail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reportType = String(req.params.reportType);
      if (!REPORT_CARDS.some((report) => report.slug === reportType && !['auditoria', 'soporte'].includes(report.slug))) {
        throw new HttpError(404, 'El reporte solicitado no existe.');
      }
      const dateRange = parseDateRange(req.query.from, req.query.to);
      const report = await this.reportService.getNamedReport(req.session.user!, reportType, dateRange);
      res.render('reportes/detail', { report, reportType, user: req.session.user, dateRange });
    } catch (error) {
      next(error);
    }
  }

  async exportPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const reportType = String(req.params.reportType);
      if (!REPORT_CARDS.some((report) => report.slug === reportType && !['auditoria', 'soporte'].includes(report.slug))) {
        throw new HttpError(404, 'El reporte solicitado no existe.');
      }
      const dateRange = parseDateRange(req.query.from, req.query.to);
      const report = await this.reportService.getNamedReport(req.session.user!, reportType, dateRange);
      ReportExportService.sendPdf(res, report, dateRange, `gastrocloud-${reportType}`);
    } catch (error) {
      next(error);
    }
  }
}
