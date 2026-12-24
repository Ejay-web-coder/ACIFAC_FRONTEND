// The financial record as the office prints it: one landscape ledger per
// machine. The machine's name is at the top left and its total expenses at the
// top right; above the column headings, a red row gives each column's total.
// Rows marked on screen have their client in yellow. After the rows come the
// total sales, total expenses and net. A machine with many rows continues on
// the next pages, with the totals and headings repeated.
import type { jsPDF } from 'jspdf';
import { COOPERATIVE_NAME } from '../../../lib/pdfLogo';
import { dateOnlyToday, formatDate } from '../../../utils/dateTime';
import { finalY, pdfText } from '../paperFormPdf';
import {
  COLUMNS, cellValue, filledRows, formatCell, formatTotal, sheetDate, sheetTitle, sheetTotals, type LedgerSheet,
} from './financialRecord';

export type PaperSize = 'a4' | 'letter' | 'long' | 'legal';

export const PAPER_SIZES: Array<{ value: PaperSize; label: string }> = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter (8.5 × 11 in)' },
  { value: 'long', label: 'Long bond (8.5 × 13 in)' },
  { value: 'legal', label: 'Legal (8.5 × 14 in)' },
];

export const FORMATS: Record<PaperSize, string | [number, number]> = { a4: 'a4', letter: 'letter', long: [215.9, 330.2], legal: 'legal' };

/** The paper last chosen on Operation Record or Trucking (both records share it). */
export const PAPER_KEY = 'acifac.financialRecord.paper';

export function loadPaper(): PaperSize {
  try {
    const saved = window.localStorage.getItem(PAPER_KEY);
    return PAPER_SIZES.some(({ value }) => value === saved) ? (saved as PaperSize) : 'a4';
  } catch {
    return 'a4';
  }
}

export function savePaper(paper: PaperSize) {
  try { window.localStorage.setItem(PAPER_KEY, paper); } catch { /* the choice is only a convenience */ }
}

type Color = [number, number, number];
const RED: Color = [224, 102, 102];
const YELLOW: Color = [255, 230, 0];
const MARGIN = { left: 10, right: 10, top: 23, bottom: 13 };
/** Date, client, then the number columns in COLUMNS order; scaled to the paper's width. */
const BASE_WIDTHS = [19, 40, 11, 13, 13, 17, 15, 21, 12, 14, 14, 15, 15, 17, 15, 19];
const SUMMARY_WIDTH = 80;

export const pdfFileName = (sheets: LedgerSheet[]) =>
  `Operation Record - ${sheets.length === 1 ? sheetTitle(sheets[0]) : 'All machines'}.pdf`.replace(/[\\/:*?"<>|]+/g, ' ');

export async function downloadFinancialRecordPdf(sheets: LedgerSheet[], paper: PaperSize = 'a4') {
  const doc = await buildFinancialRecordPdf(sheets, paper);
  doc.save(pdfFileName(sheets));
}

export async function buildFinancialRecordPdf(sheets: LedgerSheet[], paper: PaperSize = 'a4') {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: FORMATS[paper], orientation: 'landscape' });
  doc.setProperties({ title: pdfFileName(sheets).replace(/\.pdf$/, ''), creator: 'ACIFAC' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const scale = (pageWidth - MARGIN.left - MARGIN.right) / BASE_WIDTHS.reduce((sum, width) => sum + width, 0);
  const columnStyles = Object.fromEntries(BASE_WIDTHS.map((width, index) => [index, { cellWidth: width * scale }]));

  sheets.forEach((sheet, index) => {
    if (index > 0) doc.addPage();
    const rows = filledRows(sheet);
    const totals = sheetTotals(sheet);
    // Each page of this machine gets its heading once, whichever table reaches it.
    const headed = new Set<number>();
    const heading = () => {
      const page = doc.getCurrentPageInfo().pageNumber;
      if (headed.has(page)) return;
      headed.add(page);
      drawHeading(doc, sheet, totals.expenses, pageWidth);
    };

    autoTable(doc, {
      startY: MARGIN.top,
      margin: MARGIN,
      theme: 'grid',
      head: [
        ['', '', ...COLUMNS.map(({ key }) => formatTotal(totals.columns[key]))],
        ['DATE', 'CLIENT', ...COLUMNS.map(({ label }) => label)],
      ],
      body: rows.map((row) => [
        sheetDate(row.date),
        pdfText(row.client.trim().toUpperCase()),
        ...COLUMNS.map(({ key }) => formatCell(cellValue(row, key, sheet.rates))),
      ]),
      showHead: 'everyPage',
      rowPageBreak: 'avoid',
      styles: {
        font: 'helvetica', fontSize: 7.5, textColor: 17, lineColor: 70, lineWidth: 0.2,
        halign: 'center', valign: 'middle', overflow: 'linebreak', cellPadding: { top: 1.1, bottom: 1.1, left: 0.8, right: 0.8 },
      },
      // Headings a size smaller, so MAINTENANCE fits its column on every paper size.
      headStyles: { fillColor: 255, textColor: 17, fontStyle: 'bold', fontSize: 7 },
      columnStyles,
      didParseCell: (data) => {
        if (data.section === 'head' && data.row.index === 0) {
          // The totals row: red over the number columns, nothing over date and client.
          data.cell.styles.fontStyle = 'normal';
          data.cell.styles.fontSize = 7.5;
          if (data.column.index < 2) {
            data.cell.styles.fillColor = false;
            data.cell.styles.lineWidth = 0;
          } else {
            data.cell.styles.fillColor = RED;
          }
        }
        if (data.section === 'body' && data.column.index === 1 && rows[data.row.index]?.highlight) {
          data.cell.styles.fillColor = YELLOW;
        }
      },
      willDrawPage: heading,
    });

    const net = totals.net;
    autoTable(doc, {
      startY: finalY(doc) + 5,
      margin: { ...MARGIN, left: pageWidth - MARGIN.right - SUMMARY_WIDTH },
      tableWidth: SUMMARY_WIDTH,
      theme: 'grid',
      body: [
        ['TOTAL SALES', formatTotal(totals.sales)],
        ['TOTAL EXPENSES', formatTotal(totals.expenses)],
        [net < 0 ? 'NET LOSS' : 'NET INCOME', formatTotal(Math.abs(net))],
      ],
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 8.5, textColor: 17, lineColor: 70, lineWidth: 0.2, cellPadding: { top: 1.4, bottom: 1.4, left: 2, right: 2 } },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 42 }, 1: { halign: 'right' } },
      didParseCell: (data) => {
        if (data.row.index === 2) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = net < 0 ? [253, 226, 226] : [220, 241, 224];
        }
      },
      willDrawPage: heading,
    });
  });

  drawFooters(doc);
  return doc;
}

function drawHeading(doc: jsPDF, sheet: LedgerSheet, expenses: number, pageWidth: number) {
  const right = pageWidth - MARGIN.right;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(60);
  doc.text(COOPERATIVE_NAME, pageWidth / 2, 8.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('OPERATION RECORD', pageWidth / 2, 12.3, { align: 'center' });

  // The machine at the top left, with the period beside it.
  const title = pdfText(sheetTitle(sheet).toUpperCase());
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(17);
  doc.text(title, MARGIN.left, 19.5);
  const period = sheet.period.trim();
  if (period) {
    const after = MARGIN.left + doc.getTextWidth(title) + 3;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(70);
    doc.text(pdfText(period), after, 19.5);
  }

  // The total expenses at the top right, over the table's end.
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(90);
  doc.text('TOTAL EXPENSES', right, 14.6, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(17);
  doc.text(formatTotal(expenses), right, 19.5, { align: 'right' });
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
