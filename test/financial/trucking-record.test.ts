import { strToU8, zipSync } from 'fflate'
import * as XLSX from 'xlsx'
import { describe, expect, test } from 'vitest'
import {
  DEFAULT_TRUCK_RATES, TRUCKING_STORAGE_KEY, isBackload, loadTruckingBook, newTruckRow, nextMark, saveTruckingBook, truckCells, truckColumnLabel, truckTotals,
  type TruckRow, type TruckSheet,
} from '../../src/admin/components/financial/truckingRecord'
import {
  markOfColor, planTruckingImport, readTruckingWorkbook, truckDate, truckingSheetRows, type Cell, type SheetGrid,
} from '../../src/admin/components/financial/truckingExcel'
import { buildTruckingPdf } from '../../src/admin/components/financial/truckingPdf'

const row = (particulars: string, values: TruckRow['values'], extra: Partial<TruckRow> = {}): TruckRow =>
  ({ id: `${particulars}-${Object.values(values).join('-')}`, date: '', particulars, cargo: '', values, manual: {}, ...extra })
const sheetOf = (rows: TruckRow[]): TruckSheet => ({ id: 's', truck: 'TRUCK', period: '', rates: { ...DEFAULT_TRUCK_RATES }, rows })

// The office's TRUCKING RECORD sheet, as in Excel: column A empty, headings on row 3.
const HEAD: Cell[] = [null, 'DATE', 'PARTICULARS', null, 'FARE', 'NET KG', 'PAMASAHE', 'EXPENSES', 'FOOD', '20% MAINTENANCE', 'DRIVER(40%)', '60% COOP', 'NET INCOME', 'UTANG']
const r = (date: Cell, particulars: Cell, cargo: Cell, ...numbers: Cell[]): Cell[] => [null, date, particulars, cargo, ...numbers]
const OFFICE_ROWS: Cell[][] = [
  [null, null, null, null, 'TRUCKING RECORD'],
  [],
  HEAD,
  r(46104, 'RONILO SALGADO', 'CORN', 1.4, 25610, 35854, 20737, 600, 4027.4, 6443.84, 9665.76, 13693.16),
  r(46107, 'RONILO SALGADO', 'CORN', 1.5, 25900, 38850, 25030, 600, 2644, 4230.4, 6345.6, 8989.6),
  r(null, 'RONILO SALGADO', 'CORN', 1.5, 26260, 39390, 26436, 564, 2478, 3964.8, 5947.2, 8425.2),
  r(null, null, 'ONION', null, null, 0, null, null, 3200, null, 12800, 16000),
  r(null, 'RICHARD SALGADO', 'ONION', 10, 23000, 230000, 235000, null, null, 23000, null, null, '193657.'),
  r(null, 'BENJIE', 'CORN', 1.2, 26910, 32292, 34500, null, 2478.4, 3965, 5947.8, 8425.8),
  r(null, 'BACKLOAD', null, null, null, 15000, 1000),
  r('10/21/2026', 'KARGA', null, null, null, 13200, 5400, null, 1560, 2496, 3744, 5304),
  r('11/13/2026', 'BULACAN', 'PALAY', 1.5, 25230, 37845, 52000, null, null, null, null, 0),
  r(null, 'BACKLOAD', null, null, null, 29250, 1000, null, 2819, 4510, 6765, 9584),
  r(null, null, null, null, null, null, null, null, null, null, null, 201892.6),
  r(null, null, null, null, null, null, null, null, null, null, null, '-'),
]

const officeGrid = (fills?: SheetGrid['fills']): SheetGrid => ({ name: 'Sheet1', cells: OFFICE_ROWS, fills })

describe('Trucking record: computed as on the sheet', () => {
  test('pamasahe is fare × net kg; the shares are 20% maintenance, then 40% driver and 60% coop of the rest', () => {
    const sheet = sheetOf([row('RONILO SALGADO', { fare: '1.5', netKg: '25900', expenses: '25030', food: '600' })])
    const cells = truckCells(sheet).get(sheet.rows[0].id)!
    expect(cells.pamasahe).toBe(38850)
    expect(cells.maintenance).toBe(2644) // 20% of 38,850 − 25,030 − 600 = 13,220
    expect(cells.driver).toBe(4230.4)
    expect(cells.coop).toBe(6345.6)
    expect(cells.netIncome).toBe(8989.6) // maintenance + coop, as on the sheet
  })

  test('a BACKLOAD row counts with the trip above it; the shares are on its last row', () => {
    const sheet = sheetOf([
      row('BULACAN', { fare: '1.5', netKg: '25230', expenses: '52000' }),
      row('BACKLOAD', { pamasahe: '29250', expenses: '1000' }, { manual: { pamasahe: true } }),
    ])
    const cells = truckCells(sheet)
    expect(cells.get(sheet.rows[0].id)!.maintenance).toBeNull()
    expect(cells.get(sheet.rows[0].id)!.netIncome).toBeNull()
    const last = cells.get(sheet.rows[1].id)!
    // 37,845 + 29,250 − 52,000 − 1,000 = 14,095
    expect(last.maintenance).toBe(2819)
    expect(last.driver).toBe(4510.4)
    expect(last.coop).toBe(6765.6)
    expect(last.netIncome).toBe(9584.6)
    expect(isBackload({ particulars: ' back load ' })).toBe(true)
    expect(isBackload({ particulars: 'BENJIE' })).toBe(false)
  })

  test('a typed-over maintenance changes what the driver and coop get', () => {
    const sheet = sheetOf([row('KARGA', { pamasahe: '13200', expenses: '5400', maintenance: '1000' }, { manual: { pamasahe: true, maintenance: true } })])
    const cells = truckCells(sheet).get(sheet.rows[0].id)!
    expect(cells.driver).toBe(2720) // 40% of 7,800 − 1,000
    expect(cells.netIncome).toBe(5080)
  })

  test('other percents change every heading and share', () => {
    const sheet = sheetOf([row('KARGA', { pamasahe: '13200', expenses: '5400' }, { manual: { pamasahe: true } })])
    sheet.rates = { maintenancePercent: '10', driverPercent: '30' }
    expect(truckColumnLabel('maintenance', sheet.rates)).toBe('10% MAINTENANCE')
    expect(truckColumnLabel('driver', sheet.rates)).toBe('DRIVER (30%)')
    expect(truckColumnLabel('coop', sheet.rates)).toBe('70% COOP')
    expect(truckCells(sheet).get(sheet.rows[0].id)!.coop).toBe(4914) // 70% of 7,800 − 780
  })

  test('totals count trips (not backloads) and leave empty rows out', () => {
    const sheet = sheetOf([
      row('KARGA', { pamasahe: '13200', expenses: '5400' }, { manual: { pamasahe: true } }),
      row('BACKLOAD', { pamasahe: '1000' }, { manual: { pamasahe: true } }),
      newTruckRow(),
    ])
    const totals = truckTotals(sheet)
    expect(totals.trips).toBe(1)
    expect(totals.columns.pamasahe).toBe(14200)
    expect(totals.columns.netIncome).toBe(5984) // 14,200 − 5,400 = 8,800: 1,760 + 4,224
  })

  test('the mark goes none, yellow, red, none', () => {
    expect(nextMark(undefined)).toBe('yellow')
    expect(nextMark('yellow')).toBe('red')
    expect(nextMark('red')).toBeUndefined()
  })
})

describe('Trucking record: importing the office Excel sheet', () => {
  test('finds the headings, the cargo column and the percents', () => {
    const plan = planTruckingImport({ fileName: 'TRUCKING.xlsx', sheets: [officeGrid(), { name: 'Notes', cells: [['hello']] }] })
    expect(plan.ignored).toEqual(['Notes'])
    expect(plan.sheets).toHaveLength(1)
    const { sheet } = plan.sheets[0]
    expect(sheet.truck).toBe('TRUCK')
    expect(sheet.rates).toEqual({ maintenancePercent: '20', driverPercent: '40' })
    expect(sheet.rows).toHaveLength(10)
    expect(sheet.rows[0]).toMatchObject({ date: '2026-03-23', particulars: 'RONILO SALGADO', cargo: 'CORN' })
    expect(sheet.rows[1].date).toBe('2026-03-26')
    expect(sheet.rows[3]).toMatchObject({ particulars: '', cargo: 'ONION' })
    expect(sheet.rows[7].date).toBe('2026-10-21')
    expect(sheet.rows[4].values.utang).toBe('193657')
  })

  test('the totals row and the blank formula rows are left out', () => {
    const { skipped } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid()] }).sheets[0]
    expect(skipped).toHaveLength(1)
    expect(skipped[0].sheetRow).toBe(14)
    expect(skipped[0].text).toContain('201892.6')
  })

  test('every number shows as on the sheet; cells that match the formula stay automatic', () => {
    const { sheet, typedOver } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid()] }).sheets[0]
    const cells = truckCells(sheet)
    const netIncome = sheet.rows.map((item) => cells.get(item.id)!.netIncome)
    expect(netIncome).toEqual([13693.16, 8989.6, 8425.2, 16000, null, 8425.8, null, 5304, null, 9584])
    // 3/26 matches the formula throughout: nothing typed over.
    expect(sheet.rows[1].manual).toEqual({})
    // 3/23: the sheet's maintenance is not 20% of 35,854 − 20,737 − 600, so it is kept as typed.
    expect(sheet.rows[0].manual).toMatchObject({ maintenance: true, driver: true, coop: true })
    expect(sheet.rows[0].manual.netIncome).toBeUndefined()
    // BENJIE: the sheet has the trip's shares on the first row, the backload's are kept blank.
    expect(sheet.rows[6].values.maintenance).toBe('-')
    expect(cells.get(sheet.rows[6].id)!.maintenance).toBeNull()
    // 11/13: net income 0 ("-") on the first row is blank; 9,584 on the backload is kept.
    expect(cells.get(sheet.rows[8].id)!.netIncome).toBeNull()
    expect(typedOver).toBeGreaterThan(0)
    // The sheet's own total of these rows.
    expect(truckTotals(sheet, cells).columns.netIncome).toBe(70421.76)
  })

  test('yellow and red rows keep their color', () => {
    const fills = OFFICE_ROWS.map(() => [] as Array<string | null>)
    fills[8][6] = 'FFFF00'
    fills[9][7] = 'FF0000'
    const { sheet } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid(fills)] }).sheets[0]
    expect(sheet.rows[5].mark).toBe('yellow')
    expect(sheet.rows[6].mark).toBe('red')
    expect(sheet.rows[0].mark).toBeUndefined()
    expect(markOfColor('FFFF00')).toBe('yellow')
    expect(markOfColor('FF0000')).toBe('red')
    expect(markOfColor('FFFFFF')).toBeNull()
    expect(markOfColor(null)).toBeNull()
  })

  test('dates: Excel serials, M/D/YYYY and YYYY-MM-DD', () => {
    expect(truckDate(46104)).toBe('2026-03-23')
    expect(truckDate('11/6/2026')).toBe('2026-11-06')
    expect(truckDate('2026-10-25')).toBe('2026-10-25')
    expect(truckDate('BACKLOAD')).toBeNull()
    expect(truckDate(1.5)).toBeNull()
  })

  test('a sheet without FARE and NET KG or PAMASAHE is not a trucking record', () => {
    expect(planTruckingImport({ fileName: 'x.xlsx', sheets: [{ name: 'LEDGER 2026', cells: [['DATE', 'PARTICULARS', 'OR#', 'DEBIT']] }] }).sheets).toHaveLength(0)
  })
})

/** A real .xlsx with fills (SheetJS does not write fills): row 2 yellow, row 3 red. */
function styledWorkbook(): Uint8Array {
  const cellXml = (ref: string, value: Cell, style: number) => {
    if (value === null) return ''
    const s = style ? ` s="${style}"` : ''
    return typeof value === 'number' ? `<c r="${ref}"${s}><v>${value}</v></c>` : `<c r="${ref}" t="inlineStr"${s}><is><t>${value}</t></is></c>`
  }
  const rows: Array<[Cell[], number]> = [
    [['DATE', 'PARTICULARS', null, 'FARE', 'NET KG', 'PAMASAHE', 'EXPENSES', 'FOOD', '20% MAINTENANCE', 'DRIVER(40%)', '60% COOP', 'NET INCOME'], 0],
    [[null, 'BENJIE', 'CORN', 1.2, 26910, 32292, 34500, null, 2478.4, 3965, 5947.8, 8425.8], 1],
    [[null, 'BENJIE', null, 1.2, 26180, 31416, 34360, null, 2331, 3730, 5595, 7926], 2],
  ]
  const sheetData = rows.map(([cells, style], index) =>
    `<row r="${index + 1}">${cells.map((value, c) => cellXml(`${String.fromCharCode(65 + c)}${index + 1}`, value, c >= 5 ? style : 0)).join('')}</row>`).join('')
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ISUZU" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('FFFF00')}${fill('FF0000')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1"/></cellXfs></styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetData}</sheetData></worksheet>`),
  })
}

describe('Trucking record: Excel files', () => {
  test('reads a real .xlsx with its yellow and red fills; the sheet name becomes the truck', async () => {
    const file = new File([styledWorkbook()], 'TRUCKING RECORD.xlsx')
    const plan = planTruckingImport(await readTruckingWorkbook(file))
    expect(plan.sheets).toHaveLength(1)
    const { sheet } = plan.sheets[0]
    expect(sheet.truck).toBe('ISUZU')
    expect(sheet.rows.map((item) => [item.particulars, item.cargo, item.mark])).toEqual([['BENJIE', 'CORN', 'yellow'], ['BENJIE', '', 'red']])
  })

  test('a downloaded sheet is imported back the same', async () => {
    const { sheet } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid()] }).sheets[0]
    sheet.truck = 'ISUZU'
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(truckingSheetRows(sheet)), 'ISUZU')
    const data = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    const back = planTruckingImport(await readTruckingWorkbook(new File([data], 'back.xlsx'))).sheets[0]
    expect(back.skipped.map((item) => item.reason)).toEqual(['A total: the system adds up the totals itself'])
    const before = truckCells(sheet)
    const after = truckCells(back.sheet)
    expect(back.sheet.rows.map((item) => after.get(item.id))).toEqual(sheet.rows.map((item) => before.get(item.id)))
    expect(back.sheet.rows.map((item) => [item.particulars, item.cargo])).toEqual(sheet.rows.map((item) => [item.particulars, item.cargo]))
  })
})

describe('Trucking record: PDF and kept in this browser', () => {
  test('the PDF has a page per truck', async () => {
    const { sheet } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid()] }).sheets[0]
    const doc = await buildTruckingPdf([sheet, { ...sheet, id: 'b', truck: 'ELF' }], 'long')
    expect(doc.getNumberOfPages()).toBe(2)
  })

  test('saved sheets are read back as they were, marks included', () => {
    const items = new Map<string, string>()
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) } }
    const { sheet } = planTruckingImport({ fileName: 'x.xlsx', sheets: [officeGrid()] }).sheets[0]
    sheet.rows[0].mark = 'red'
    expect(saveTruckingBook({ version: 1, activeSheetId: sheet.id, sheets: [sheet] }, storage)).toBe(true)
    const loaded = loadTruckingBook(storage)
    expect(loaded.sheets[0]).toEqual(sheet)
    items.set(TRUCKING_STORAGE_KEY, '{broken')
    expect(loadTruckingBook(storage).sheets[0].rows).toHaveLength(1)
  })
})
