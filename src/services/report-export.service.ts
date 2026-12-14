import PDFDocument from 'pdfkit';
import { Response } from 'express';
import { ReportTable } from './report.service';
import { DateRangeFilter } from '../utils/date-range.util';

export class ReportExportService {
  static sendPdf(res: Response, report: ReportTable, dateRange: DateRangeFilter, fileName: string): void {
    const document = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    document.pipe(res);

    const pageWidth = document.page.width;
    const margin = document.page.margins.left;
    const tableWidth = pageWidth - margin - document.page.margins.right;
    const drawPageHeading = (continuation = false) => {
      document.font('Helvetica-Bold').fontSize(18).fillColor('#0d3156')
        .text(continuation ? `${report.title} (continuación)` : report.title, margin, 28, { width: tableWidth });
      document.font('Helvetica').fontSize(9).fillColor('#40566d')
        .text(report.description, margin, 54, { width: tableWidth });
      const period = dateRange.from || dateRange.to
        ? `Período: ${dateRange.from || 'inicio'} a ${dateRange.to || 'hoy'}`
        : 'Período: todos los registros disponibles';
      document.text(`${period} · Generado: ${new Date().toLocaleString('es-AR')}`, margin, 70, { width: tableWidth });
    };
    const drawTableHeader = (y: number): number => {
      const widths = report.headers.map(() => tableWidth / report.headers.length);
      let x = margin;
      document.rect(margin, y, tableWidth, 22).fill('#123b62');
      report.headers.forEach((header, index) => {
        document.font('Helvetica-Bold').fontSize(8).fillColor('#ffffff')
          .text(header, x + 4, y + 6, { width: widths[index] - 8, lineBreak: false, ellipsis: true });
        x += widths[index];
      });
      document.fillColor('#172b3e');
      return y + 22;
    };

    drawPageHeading();
    let y = 100;
    y = drawTableHeader(y);
    if (!report.rows.length) {
      document.font('Helvetica').fontSize(10).fillColor('#40566d')
        .text('No hay datos para el rango de fechas seleccionado.', margin, y + 12);
    } else {
      const widths = report.headers.map(() => tableWidth / report.headers.length);
      for (const row of report.rows) {
        if (y + 22 > document.page.height - document.page.margins.bottom - 24) {
          document.addPage();
          drawPageHeading(true);
          y = drawTableHeader(100);
        }
        if (Math.floor(y / 22) % 2 === 0) document.rect(margin, y, tableWidth, 22).fill('#eef3f8');
        let x = margin;
        row.forEach((value, index) => {
          document.font('Helvetica').fontSize(8).fillColor('#172b3e')
            .text(String(value ?? '—'), x + 4, y + 6, { width: widths[index] - 8, lineBreak: false, ellipsis: true });
          x += widths[index];
        });
        y += 22;
      }
    }

    const pages = document.bufferedPageRange();
    for (let index = pages.start; index < pages.start + pages.count; index += 1) {
      document.switchToPage(index);
      document.font('Helvetica').fontSize(8).fillColor('#60758a')
        .text(`GastroCloud · Página ${index + 1} de ${pages.count}`, margin, document.page.height - 23, {
          width: tableWidth,
          align: 'right',
        });
    }
    document.end();
  }
}
