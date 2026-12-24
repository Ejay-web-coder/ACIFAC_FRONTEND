import { describe, expect, test } from 'vitest'
import {
  DEFAULT_RATES, STORAGE_KEY, areaLabel, cellValue, filledRows, formatCell, formatTotal, isRowEmpty, isTractorSheet, loadBook, newBook, newRow, newSheet,
  parseNumber, saveBook, sheetDate, sheetTotals, sortRowsByDate, type LedgerRow, type LedgerSheet,
} from '../../src/admin/components/financial/financialRecord'
import { buildFinancialRecordPdf, pdfFileName } from '../../src/admin/components/financial/financialRecordPdf'

const row = (date: string, client: string, values: LedgerRow['values'], extra: Partial<LedgerRow> = {}): LedgerRow =>
  ({ id: `${date}-${client}`, date, client, values, manual: {}, ...extra })

// Rows from the paper YANMAR ledger.
const yanmar = (): LedgerSheet => ({
  id: 'yanmar',
  machine: 'YANMAR',
  period: '',
  rates: { ...DEFAULT_RATES },
  rows: [
    row('2026-09-25', 'Ronilo Salgado', { area: '1', ani: '111', hunos: '13.5', diesel: '5500', food: '900', bilad: '420' }, { manual: { bilad: true } }),
    row('2026-09-26', 'E. Martinez', { area: '0.5', ani: '57', hunos: '7', diesel: '4000', food: '900' }, { highlight: true }),
    row('2026-10-18', '', { diesel: '12980' }),
    row('2026-10-04', 'Ronie Benavidez', { area: '1', ani: '147', hunos: '17.5', maintenance: '5630', food: '900', kilos: '4626', sales: '101772' }),
  ],
})

describe('Financial record: automatic cells, as on the paper ledger', () => {
  test('sako, canvas, bilad, per diem and direct labor follow from the row', () => {
    const sheet = yanmar()
    const martinez = sheet.rows[1]
    expect(cellValue(martinez, 'sako', sheet.rates)).toBe(570) // ani 57 × 10
    expect(cellValue(martinez, 'canvas', sheet.rates)).toBe(285) // ani 57 × 5
    expect(cellValue(martinez, 'bilad', sheet.rates)).toBe(210) // hunos 7 × 30
    expect(cellValue(martinez, 'perDiem', sheet.rates)).toBe(75) // 0.5 ha × 150
    expect(cellValue(martinez, 'directLabor', sheet.rates)).toBe(1197) // ani 57 × 21
  })

  test('a cell typed over keeps what was typed; the others stay automatic', () => {
    const sheet = yanmar()
    const ronilo = sheet.rows[0]
    expect(cellValue(ronilo, 'bilad', sheet.rates)).toBe(420) // automatic would be 405
    expect(cellValue(ronilo, 'directLabor', sheet.rates)).toBe(2331)
  })

  test('a row without ani, hunos or area leaves those cells blank', () => {
    const sheet = yanmar()
    const dieselOnly = sheet.rows[2]
    expect(cellValue(dieselOnly, 'sako', sheet.rates)).toBeNull()
    expect(cellValue(dieselOnly, 'perDiem', sheet.rates)).toBeNull()
    expect(cellValue(dieselOnly, 'diesel', sheet.rates)).toBe(12980)
  })

  test('changing a rate changes every automatic cell of the sheet', () => {
    const sheet = yanmar()
    sheet.rates.directLaborPerAni = '25'
    expect(cellValue(sheet.rows[1], 'directLabor', sheet.rates)).toBe(1425)
  })

  test('typed numbers may have commas, spaces or the peso sign; anything else is blank', () => {
    expect(parseNumber('18,000')).toBe(18000)
    expect(parseNumber(' ₱1 050.50 ')).toBe(1050.5)
    expect(parseNumber('')).toBeNull()
    expect(parseNumber('abc')).toBeNull()
  })
})

describe('Financial record: totals', () => {
  test('each column is added up, and the expenses run from diesel to direct labor', () => {
    const totals = sheetTotals(yanmar())
    expect(totals.columns.area).toBe(2.5)
    expect(totals.columns.ani).toBe(315)
    expect(totals.columns.hunos).toBe(38)
    expect(totals.columns.diesel).toBe(22480)
    expect(totals.columns.sako).toBe(3150)
    expect(totals.columns.directLabor).toBe(6615)
    // 22480 diesel + 3150 sako + 5630 maintenance + 2700 food + 1155 bilad + 1575 canvas + 375 per diem + 6615 direct labor
    expect(totals.expenses).toBe(43680)
    expect(totals.sales).toBe(101772)
    expect(totals.net).toBe(58092)
  })

  test('a new empty row at the end (with only its food filled in) is not counted', () => {
    const sheet = yanmar()
    sheet.rows.push(newRow(sheet.rates))
    expect(isRowEmpty(sheet.rows[4])).toBe(true)
    expect(filledRows(sheet)).toHaveLength(4)
    expect(sheetTotals(sheet).columns.food).toBe(2700)
  })

  test('edge case: decimals add up without floating-point noise', () => {
    const sheet = newSheet('KUBOTA')
    sheet.rows = [row('', 'A', { area: '0.1' }), row('', 'B', { area: '0.2' }), row('', 'C', { area: '0.3' })]
    expect(sheetTotals(sheet).columns.area).toBe(0.6)
  })

  test('edge case: expenses over sales give a negative net', () => {
    const sheet = newSheet('KUBOTA')
    sheet.rows = [row('2026-09-13', 'No operation (sira)', { food: '1050', maintenance: '3350' })]
    expect(sheetTotals(sheet).net).toBe(-4400)
  })
})

describe('Financial record: rows, dates and numbers on the sheet', () => {
  test('sorting puts dated rows oldest first, undated rows after them', () => {
    const sorted = sortRowsByDate([row('2026-10-11', 'B', {}), row('', 'X', {}), row('2026-09-25', 'A', {})])
    expect(sorted.map((item) => item.client)).toEqual(['A', 'B', 'X'])
  })

  test('dates are written as on the sheet, and numbers with commas', () => {
    expect(sheetDate('2026-09-05')).toBe('9/5/2026')
    expect(formatCell(18000)).toBe('18,000')
    expect(formatCell(2110.5)).toBe('2,110.5')
    expect(formatCell(null)).toBe('')
    expect(formatTotal(266402)).toBe('266,402.00')
  })
})

describe('Financial record: a tractor sheet shows the area operated', () => {
  test('a tractor by its name, or by the machine type in the machinery list', () => {
    expect(isTractorSheet({ machine: 'Tractor w/ Rotavator 1' })).toBe(true)
    expect(isTractorSheet({ machine: '  KUBOTA HAND TRACTOR ' })).toBe(true)
    expect(isTractorSheet({ machine: 'YANMAR' })).toBe(false)
    expect(isTractorSheet({ machine: '' })).toBe(false)
    expect(isTractorSheet({ machine: 'Kubota L5018 ' }, new Set(['kubota l5018']))).toBe(true)
    expect(areaLabel(true)).toBe('Area operated')
    expect(areaLabel(false)).toBe('Area harvested')
  })
})

describe('Financial record: kept in this browser', () => {
  const memory = () => {
    const items = new Map<string, string>()
    return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) }, items }
  }

  test('saved sheets are read back as they were', () => {
    const storage = memory()
    const book = { version: 1 as const, activeSheetId: 'yanmar', sheets: [yanmar()] }
    expect(saveBook(book, storage)).toBe(true)
    const loaded = loadBook(storage)
    expect(loaded.activeSheetId).toBe('yanmar')
    expect(loaded.sheets[0].rows[0].manual).toEqual({ bilad: true })
    expect(loaded.sheets[0].rows[1].highlight).toBe(true)
    expect(sheetTotals(loaded.sheets[0])).toEqual(sheetTotals(yanmar()))
  })

  test('nothing saved, or something unreadable, gives one empty sheet', () => {
    expect(loadBook(memory()).sheets).toHaveLength(1)
    const broken = memory()
    broken.items.set(STORAGE_KEY, '{not json')
    expect(loadBook(broken).sheets).toHaveLength(1)
  })

  test('edge case: storage that refuses to save reports it', () => {
    const full = { setItem: () => { throw new Error('QuotaExceededError') } }
    expect(saveBook(newBook(), full)).toBe(false)
  })
})

describe('Financial record PDF', () => {
  test('one landscape ledger with the machine, its totals and its rows', async () => {
    const doc = await buildFinancialRecordPdf([yanmar()], 'a4')
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight())
    const text = doc.output()
    expect(text).toContain('YANMAR')
    expect(text).toContain('43,680.00') // total expenses, top right
    expect(text).toContain('RONILO SALGADO')
    expect(text).toContain('9/25/2026')
    expect(text).toContain('MAINTENANCE')
    expect(text).toContain('LABOR') // DIRECT LABOR, on two lines as on the paper sheet
    expect(text).toContain('NET INCOME')
  })

  test('edge case: on the narrowest paper (Letter) the headings and totals are not split mid-word', async () => {
    const text = (await buildFinancialRecordPdf([yanmar()], 'letter')).output()
    expect(text).toContain('(MAINTENANCE)')
    expect(text).toContain('(22,480.00)') // the diesel total on one line
  })

  test('every machine starts on its own page', async () => {
    const kubota = newSheet('KUBOTA')
    kubota.rows = [row('2026-09-11', 'Cleofe Galupe', { area: '0.5', ani: '70', hunos: '9' })]
    const doc = await buildFinancialRecordPdf([yanmar(), kubota], 'long')
    expect(doc.getNumberOfPages()).toBe(2)
    expect(pdfFileName([yanmar(), kubota])).toBe('Operation Record - All machines.pdf')
    expect(pdfFileName([kubota])).toBe('Operation Record - KUBOTA.pdf')
  })
})
