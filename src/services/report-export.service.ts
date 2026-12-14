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
    const drawSingleLine = (value: unknown, x: number, y: number, width: number): void => {
      const text = String(value ?? '—');
      document.fontSize(8);
      if (document.widthOfString(text) <= width) {
        document.text(text, x, y, { width, lineBreak: false });
        return;
      }
      let shortened = text;
      while (shortened.length > 1 && document.widthOfString(`${shortened}…`) > width) {
        shortened = shortened.slice(0, -1);
      }
      document.text(`${shortened}…`, x, y, { width, lineBreak: false });
    };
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
    if (report.chart) {
      const points = report.chart.points.slice(0, 8);
      const maxValue = Math.max(1, ...points.map((point) => Number(point.value) || 0));
      document.font('Helvetica-Bold').fontSize(11).fillColor('#0d3156')
        .text(report.chart.title, margin, y, { width: tableWidth });
      y += 18;
      if (!points.length) {
        document.font('Helvetica').fontSize(9).fillColor('#60758a')
          .text('No hay datos para graficar en el período seleccionado.', margin, y, { width: tableWidth });
        y += 24;
      }
      const labelWidth = 135;
      const valueWidth = 150;
      const barWidth = tableWidth - labelWidth - valueWidth - 16;
      for (const point of points) {
        document.font('Helvetica').fontSize(8).fillColor('#172b3e');
        drawSingleLine(point.label, margin, y + 2, labelWidth - 8);
        document.roundedRect(margin + labelWidth, y, barWidth, 10, 4).fill('#e4edf6');
        const width = Math.max(point.value > 0 ? 2 : 0, (Math.max(0, point.value) / maxValue) * barWidth);
        const barColor = point.status === 'critical' ? '#dc4d5d'
          : point.status === 'warning' ? '#e5b63b'
            : point.status === 'ok' ? '#31a875' : '#3186cf';
        if (width > 0) document.roundedRect(margin + labelWidth, y, width, 10, 4).fill(barColor);
        if (point.thresholdValue && point.thresholdValue > 0) {
          const thresholdX = margin + labelWidth + Math.min(barWidth, (point.thresholdValue / maxValue) * barWidth);
          document.moveTo(thresholdX, y - 2).lineTo(thresholdX, y + 12).lineWidth(1.5).stroke('#17334e');
        }
        document.font('Helvetica').fontSize(8).fillColor('#40566d');
        drawSingleLine(point.formattedValue, margin + labelWidth + barWidth + 8, y + 2, valueWidth - 8);
        y += 12;
      }
      y += 10;
    }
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
          document.font('Helvetica').fillColor('#172b3e');
          drawSingleLine(value, x + 4, y + 6, widths[index] - 8);
          x += widths[index];
        });
        y += 22;
      }
    }

    const pages = document.bufferedPageRange();
    for (let index = pages.start; index < pages.start + pages.count; index += 1) {
      document.switchToPage(index);
      const bottomMargin = document.page.margins.bottom;
      // Keep the footer inside the physical page so PDFKit cannot create an
      // extra page while writing it after the page count has been captured.
      document.page.margins.bottom = 0;
      document.font('Helvetica').fontSize(8).fillColor('#60758a')
        .text(`GastroCloud · Página ${index + 1} de ${pages.count}`, margin, document.page.height - 18, {
          width: tableWidth,
          align: 'right',
          lineBreak: false,
        });
      document.page.margins.bottom = bottomMargin;
    }
    document.end();
  }
}
