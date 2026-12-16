// The trucking record as the office prints it: one landscape sheet per truck,
// "TRUCKING RECORD" across the top, the truck at the top left, then the trips
// with the same columns as the Excel sheet. Rows marked yellow or red are colored
// from PAMASAHE to NET INCOME, as on the sheet. A TOTAL row ends each truck.
import type { jsPDF } from 'jspdf';
import { COOPERATIVE_NAME } from '../../../lib/pdfLogo';
import { dateOnlyToday, formatDate } from '../../../utils/dateTime';
import { pdfText } from '../paperFormPdf';
import { FORMATS, type PaperSize } from './financialRecordPdf';
import { formatCell, formatTotal, sheetDate } from './financialRecord';
import { truckingFileName } from './truckingExcel';
import {
  MARKED_COLUMNS, TRUCK_COLUMNS, filledTruckRows, truckCells, truckColumnLabel, truckSheetTitle, truckTotals, type TruckField, type TruckSheet,
} from './truckingRecord';

type Color = [number, number, number];
const MARK_COLORS: Record<'yellow' | 'red', Color> = { yellow: [255, 240, 0], red: [255, 40, 40] };
const MARGIN = { left: 10, right: 10, top: 25, bottom: 13 };
/** Date, particulars, cargo, then TRUCK_COLUMNS; scaled to the paper's width. */
const BASE_WIDTHS = [18, 38, 15, 11, 18, 20, 20, 14, 22, 19, 19, 20, 18];
const FIRST_NUMBER = 3;

export async function downloadTruckingPdf(sheets: TruckSheet[], paper: PaperSize = 'a4') {
  const doc = await buildTruckingPdf(sheets, paper);
  doc.save(truckingFileName(sheets, 'pdf'));
}

/** Money with two decimals; the fare and the kilos as typed. */
const cellText = (field: TruckField, value: number | null) =>
  value === null ? '' : field === 'fare' || field === 'netKg' ? formatCell(value) : formatTotal(value);

export async function buildTruckingPdf(sheets: TruckSheet[], paper: PaperSize = 'a4') {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: FORMATS[paper], orientation: 'landscape' });
  doc.setProperties({ title: truckingFileName(sheets, 'pdf').replace(/\.pdf$/, ''), creator: 'ACIFAC' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const scale = (pageWidth - MARGIN.left - MARGIN.right) / BASE_WIDTHS.reduce((sum, width) => sum + width, 0);
  const columnStyles = Object.fromEntries(BASE_WIDTHS.map((width, index) => [index, { cellWidth: width * scale, halign: index >= FIRST_NUMBER ? 'right' as const : 'center' as const }]));

  sheets.forEach((sheet, index) => {
    if (index > 0) doc.addPage();
    const rows = filledTruckRows(sheet);
    const cells = truckCells(sheet);
    const totals = truckTotals(sheet, cells);
    const headed = new Set<number>();

    autoTable(doc, {
      startY: MARGIN.top,
      margin: MARGIN,
      theme: 'grid',
      head: [['DATE', 'PARTICULARS', '', ...TRUCK_COLUMNS.map(({ key }) => truckColumnLabel(key, sheet.rates))]],
      body: rows.map((row) => [
        sheetDate(row.date),
        pdfText(row.particulars.trim().toUpperCase()),
        pdfText(row.cargo.trim().toUpperCase()),
        ...TRUCK_COLUMNS.map(({ key }) => cellText(key, cells.get(row.id)?.[key] ?? null)),
      ]),
      foot: [['', 'TOTAL', '', ...TRUCK_COLUMNS.map(({ key }) => (key === 'fare' ? '' : cellText(key, totals.columns[key])))]],
      showHead: 'everyPage',
      showFoot: 'lastPage',
      rowPageBreak: 'avoid',
      styles: {
        font: 'helvetica', fontSize: 7.5, textColor: 17, lineColor: 70, lineWidth: 0.2,
        valign: 'middle', overflow: 'linebreak', cellPadding: { top: 1.1, bottom: 1.1, left: 0.9, right: 0.9 },
      },
      headStyles: { fillColor: 255, textColor: 17, fontStyle: 'normal', fontSize: 7, halign: 'center' },
      footStyles: { fillColor: [235, 235, 235], textColor: 17, fontStyle: 'bold' },
      columnStyles,
      didParseCell: (data) => {
        if (data.section === 'foot' && data.column.index >= FIRST_NUMBER) data.cell.styles.halign = 'right';
        if (data.section !== 'body' || data.column.index < FIRST_NUMBER) return;
        const mark = rows[data.row.index]?.mark;
        const field = TRUCK_COLUMNS[data.column.index - FIRST_NUMBER]?.key;
        if (mark && field && MARKED_COLUMNS.includes(field)) data.cell.styles.fillColor = MARK_COLORS[mark];
      },
      willDrawPage: () => {
        const page = doc.getCurrentPageInfo().pageNumber;
        if (headed.has(page)) return;
        headed.add(page);
        drawHeading(doc, sheet, pageWidth);
      },
    });
  });

  drawFooters(doc);
  return doc;
}

function drawHeading(doc: jsPDF, sheet: TruckSheet, pageWidth: number) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(70);
  doc.text(COOPERATIVE_NAME, pageWidth / 2, 7.5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(17);
  doc.text('TRUCKING RECORD', pageWidth / 2, 15, { align: 'center' });

  const title = pdfText(truckSheetTitle(sheet).toUpperCase());
  doc.setFontSize(10.5);
  doc.text(title, MARGIN.left, 21.5);
  const after = MARGIN.left + doc.getTextWidth(title) + 3;
  const period = sheet.period.trim();
  if (period) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(70);
    doc.text(pdfText(period), after, 21.5);
  }
}

function drawFooters(doc: jsPDF) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const made = `Generated ${formatDate(dateOnlyToday())}`;
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120);
    doc.text(made, MARGIN.left, height - 6);
    doc.text(`Page ${page} of ${pages}`, width - MARGIN.right, height - 6, { align: 'right' });
  }
}
