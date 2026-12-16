// Cash Ledger exports: an Excel workbook (.xlsx) and a print view (the browser's
// Print, where "Save as PDF" makes the PDF). Amounts go to Excel as numbers with
// the 1,234.56 format, dates as real Excel dates.
import { escapeHtml } from '../utils/html';
import { centsToNumber } from './money';

/** A spreadsheet cell: text, a number, an amount in centavos or a YYYY-MM-DD date. */
export type XCell = string | number | null | { cents: number } | { date: string };
export interface XSheet { name: string; rows: XCell[][]; widths?: number[] }

const excelDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86400000;
};

export async function downloadWorkbook(fileName: string, sheets: XSheet[]) {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const plain = sheet.rows.map((row) => row.map((cell) => {
      if (cell && typeof cell === 'object') return 'cents' in cell ? centsToNumber(cell.cents) : excelDate(cell.date);
      return cell;
    }));
    const worksheet = XLSX.utils.aoa_to_sheet(plain);
    sheet.rows.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell || typeof cell !== 'object') return;
      const target = worksheet[XLSX.utils.encode_cell({ r, c })];
      if (target) target.z = 'cents' in cell ? '#,##0.00' : 'mm/dd/yyyy';
    }));
    if (sheet.widths) worksheet['!cols'] = sheet.widths.map((wch) => ({ wch }));
    // Sheet names: at most 31 characters, none of : \ / ? * [ ]
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31));
  }
  XLSX.writeFile(workbook, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export interface PrintColumn { label: string; align?: 'left' | 'right' }
export interface PrintSection {
  heading?: string;
  columns: PrintColumn[];
  rows: string[][];
  /** Rows shown in bold, e.g. totals, by index in `rows`. */
  boldRows?: number[];
}

/** Opens the print view in a new tab and the browser's Print dialog (Save as PDF there). Returns false when the tab was blocked. */
export function printDocument({ title, subtitle, sections, landscape = false }: { title: string; subtitle?: string; sections: PrintSection[]; landscape?: boolean }): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  const body = sections.map((section) => `
    ${section.heading ? `<h2>${escapeHtml(section.heading)}</h2>` : ''}
    <table>
      <thead><tr>${section.columns.map((column) => `<th class="${column.align === 'right' ? 'r' : ''}">${escapeHtml(column.label)}</th>`).join('')}</tr></thead>
      <tbody>${section.rows.map((row, index) => `<tr class="${section.boldRows?.includes(index) ? 'b' : ''}">${row.map((cell, c) => `<td class="${section.columns[c]?.align === 'right' ? 'r' : ''}">${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>`).join('');
  win.document.open();
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>
      @page { size: ${landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
      body { font-family: Arial, Helvetica, sans-serif; color: #111; margin: 0; }
      h1 { font-size: 16px; margin: 0; } h2 { font-size: 13px; margin: 16px 0 6px; }
      p.sub { font-size: 11px; color: #555; margin: 2px 0 10px; }
      table { border-collapse: collapse; width: 100%; font-size: ${landscape ? 8 : 10}px; }
      th, td { border: 1px solid #bbb; padding: 3px 5px; text-align: left; vertical-align: top; }
      th { background: #eef5ee; } .r { text-align: right; white-space: nowrap; } tr.b td { font-weight: bold; background: #f6f6f6; }
      thead { display: table-header-group; } tr { page-break-inside: avoid; }
    </style></head><body>
    <h1>${escapeHtml(title)}</h1>${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ''}${body}
    <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 200); });</script>
    </body></html>`);
  win.document.close();
  return true;
}
