import { describe, expect, test } from 'vitest'
import {
  buildImport, cellDate, columnLetter, describeColumns, excelSerialToDate, fileStart, findLedgerMatches, findLedgerSheet, guessHeader, headerKey, headerProblem, leaveOutExisting, planImport, type Cell, type Grid, type ImportChoices,
} from '../../src/cash-ledger/excelImport'
import { monthSpan } from '../../src/cash-ledger/calc'
import type { ImportEntryInput, LedgerCategory, LedgerEntry } from '../../src/cash-ledger/api'

// A small copy of "LEDGER 2026 - Ms.A.xlsx": the same layout and the same quirks.
const col = (letters: string) => letters.split('').reduce((value, char) => value * 26 + char.charCodeAt(0) - 64, 0) - 1
const INCOME = ['SHARE CAPITAL', 'MEMBERS FEE', 'HARVESTER COLLECTION', 'PCIC  INCOME', 'POULTRY SALES']
const EXPENSE = ['Transpo', 'Gas,Oil and Lubs', 'Direct Labor', 'MISC', 'comission', 'Prof. Fee', 'Incentives @ Allowances', 'Social Community service']
const U = col('I') + INCOME.length + 1

function ledgerRow(values: Record<string, Cell>, amounts: Record<string, number | string> = {}): Cell[] {
  const row: Cell[] = Array(U + EXPENSE.length + 3).fill(null)
  for (const [letter, value] of Object.entries(values)) row[col(letter)] = value
  for (const [header, value] of Object.entries(amounts)) {
    const income = INCOME.indexOf(header)
    row[income >= 0 ? col('I') + income : U + EXPENSE.indexOf(header)] = value
  }
  return row
}

function workbook(): { fileName: string; sheetNames: string[]; sheets: Record<string, Grid>; date1904: boolean } {
  const headers = ledgerRow({ A: 'Date ', B: 'Particulars', C: 'OR#', D: 'Debit', E: 'CV#', F: 'Credit', G: 'Balance' })
  INCOME.forEach((name, index) => { headers[col('I') + index] = name })
  EXPENSE.forEach((name, index) => { headers[U + index] = name })
  headers[U + EXPENSE.length + 1] = 'expenses' // a label after the blank column, not a category
  const ledger: Grid = [
    ledgerRow({ I: 42500 }), // row 1: the sheet's own totals (formulas), ignored
    headers,
    ledgerRow({ B: 'Beginning balance ', G: 142296 }),
    ledgerRow({ A: 46023, B: 'Poultry  sales', C: 768, D: 688211, G: 830507 }, { 'POULTRY SALES': 688211 }),
    ledgerRow({ A: 46023, B: 'E.Salgado', D: 0, F: 838587, G: -8080 }, { Transpo: 838587 }),
    // Debit typed as 200 while the category says 100.
    ledgerRow({ A: 46025, B: 'Cleofe Galupe', C: 769, D: 200, G: -7880 }, { 'MEMBERS FEE': 100 }),
    // The balance formula forgot to subtract this credit (G stays at -7,880).
    ledgerRow({ A: 46026, B: 'C. Galupe', F: 10868, G: -7880 }, { 'Direct Labor': 9104, MISC: 790, comission: 974 }),
    // Dated 2025 by mistake.
    ledgerRow({ A: 45763, B: 'E.Salgado', F: 500, G: -8380 }, { 'Gas,Oil and Lubs': 500 }),
    // A cancelled receipt: OR# with no amount.
    ledgerRow({ A: 46027, B: 'C. Galupe', C: 795, E: 'CANCELLED' }),
    // OR# with no amount on this sheet; Cash receipts has it.
    ledgerRow({ A: 46028, B: 'C. Galupe', C: 878 }),
    ledgerRow({ A: 46029, B: 'Group', F: 300 }, { 'Prof. Fee': 100, 'Incentives @ Allowances': 100, 'Social Community service': 100 }),
    ledgerRow({ G: -8680 }), // only the running-balance formula: not an entry
  ]
  const receiptsHeader: Cell[] = ['DATE', 'Particulars', 'OR#', 'AMOUNT', ...INCOME]
  const receipt = (date: number | null, name: string, or: number | null, amounts: Record<string, number | string>): Cell[] => {
    const row: Cell[] = [date, name, or, null, ...INCOME.map(() => null)]
    for (const [header, value] of Object.entries(amounts)) row[4 + INCOME.indexOf(header)] = value
    return row
  }
  const cashReceipts: Grid = [
    [null, null, null, 4683562.58],
    receiptsHeader,
    [],
    ['BEGINNING', null, null, 736201],
    receipt(46023, 'Poultry  sales', 768, { 'POULTRY SALES': 688211 }),
    receipt(46025, 'Cleofe Galupe', 769, { 'HARVESTER COLLECTION': 100000 }), // differs from the ledger sheet
    receipt(46027, 'Cleofe Galupe', 795, { 'MEMBERS FEE': 'CANCELLED' }),
    receipt(46028, 'C. Galupe', 878, { 'HARVESTER COLLECTION': 75868.12 }),
    receipt(46296, 'PCIC', 879, { 'PCIC  INCOME': 33913.21 }), // not on the ledger sheet
    [],
    receipt(null, 'SHARE CAPITAL', 53500, {}), // the summary block under the receipts
  ]
  return { fileName: 'LEDGER 2026 -Ms.A.xlsx', sheetNames: ['LEDGER 2026 ', 'LEDGER 2026 (5)', 'Cash receipts 2026'], sheets: { 'LEDGER 2026 ': ledger, 'LEDGER 2026 (5)': [], 'Cash receipts 2026': cashReceipts }, date1904: false }
}

let id = 1
const category = (type: LedgerCategory['type'], name: string): LedgerCategory => ({ id: id++, type, name, sortOrder: id, isActive: true, uses: 0 })
const categories: LedgerCategory[] = [
  ...['Share Capital', 'Members Fee', 'Harvester Collection', 'PCIC Income', 'Poultry Sales'].map((name) => category('income', name)),
  ...['Transpo', 'Gas, Oil and Lubs', 'Direct Labor', 'Misc', 'Commission', 'Professional Fee', 'Incentives & Allowances', 'Social Community Service'].map((name) => category('expense', name)),
]
const byName = (name: string) => categories.find((item) => item.name === name)!.id
const none = (): ImportChoices => ({ addFromReceipts: new Set(), useReceiptsVersion: new Set(), columnMap: new Map() })

describe('Cash Ledger import: reading cells', () => {
  test('dates stored as Excel serials and as text', () => {
    expect(excelSerialToDate(46023)).toBe('2026-01-01')
    expect(cellDate(46023)).toBe('2026-01-01')
    expect(cellDate('2026-02-03')).toBe('2026-02-03')
    expect(cellDate('1/5/2026')).toBe('2026-01-05')
    expect(cellDate('Jan 5, 2026')).toBe('2026-01-05')
    expect(cellDate('Beginning')).toBeNull()
    expect(cellDate(768)).toBeNull()
  })

  test('headers matched by name, ignoring case and spaces, with the sheet spellings fixed', () => {
    expect(headerKey('PCIC  INCOME')).toBe(headerKey('PCIC Income'))
    expect(headerKey('Gas,Oil and Lubs')).toBe(headerKey('Gas, Oil and Lubs'))
    expect(headerKey('comission')).toBe(headerKey('Commission'))
    expect(headerKey('Meeting & Confirence')).toBe(headerKey('Meeting & Conference'))
    expect(headerKey('Affiliiation')).toBe(headerKey('Affiliation'))
    expect(headerKey('Incentives @ Allowances')).toBe(headerKey('Incentives & Allowances'))
    expect(headerKey('Prof. Fee')).toBe(headerKey('Professional Fee'))
    expect(headerKey('Repair & Maint')).toBe(headerKey('Repair & Maintenance'))
    expect(headerKey('GA EXPENSES')).toBe(headerKey('GA Expenses'))
    expect(columnLetter(col('BH'))).toBe('BH')
  })

  test('the ledger sheet with the trailing space, not its copy', () => {
    expect(findLedgerSheet(['LEDGER 2026 (5)', 'LEDGER 2026 ', 'Cash receipts 2026'])).toBe('LEDGER 2026 ')
  })
})

describe('Cash Ledger import: the plan', () => {
  const plan = planImport(workbook(), 2026)

  test('beginning balance, entries in sheet order, the row-1 totals and formula-only rows left out', () => {
    expect(plan.beginningCents).toBe(14229600)
    expect(plan.rows.map((row) => row.sheetRow)).toEqual([4, 5, 6, 7, 8, 9, 10, 11])
    expect(plan.rows[0]).toMatchObject({ date: '2026-01-01', particulars: 'Poultry sales', orNo: '768' })
    expect(plan.columns.filter((column) => column.type === 'expense')).toHaveLength(EXPENSE.length)
    expect(plan.errors).toEqual([])
  })

  test('a 2025 date is put into 2026 and shown', () => {
    expect(plan.rows[4]).toMatchObject({ date: '2026-04-16', dateNote: 'Dated 2025-04-16, outside 2026; imported as 2026-04-16.' })
  })

  test('where the sheet itself went wrong: typed Debit, a balance that forgot a credit', () => {
    expect(plan.typedMismatch).toEqual([{ sheetRow: 6, column: 'Debit', typed: 20000, categories: 10000 }])
    // Row 6: the balance followed the typed 200 instead of 100; row 7: the credit was never subtracted.
    expect(plan.balanceBreaks.map((item) => [item.sheetRow, item.jump])).toEqual([[6, 10000], [7, 1086800]])
    expect(plan.sheetEnding).toEqual({ cents: -868000, sheetRow: 12, cell: 'G12' })
  })

  test('the Cash receipts sheet compared OR# by OR#', () => {
    expect(plan.receipts.map((receipt) => receipt.orNo)).toEqual(['768', '769', '795', '878', '879'])
    expect(plan.onlyInReceipts.map((receipt) => receipt.orNo)).toEqual(['879'])
    expect(plan.amountDiffers.map((item) => [item.row.orNo, item.ledgerCents, item.receipt.total])).toEqual([['769', 10000, 10000000]])
    expect(plan.noAmount.map((item) => [item.row.orNo, item.row.cancelled, item.receipt?.total ?? null])).toEqual([['795', true, null], ['878', false, 7586812]])
  })

  test('the ledger sheet version by default; totals per category from the amounts', () => {
    const result = buildImport(plan, categories, none())
    expect(result.unresolved).toEqual([])
    expect(result.receipts).toBe(2)
    expect(result.disbursements).toBe(4)
    expect(result.debit).toBe(68821100 + 10000)
    expect(result.credit).toBe(83858700 + 1086800 + 50000 + 30000)
    expect(result.byCategory.get(byName('Commission'))).toBe(97400)
    expect(result.byCategory.get(byName('Social Community Service'))).toBe(10000)
    expect(result.entries[0]).toEqual({ source: 'Row 4', entryDate: '2026-01-01', entryType: 'receipt', particulars: 'Poultry sales', orNo: '768', cvNo: null, remarks: null, lines: [{ categoryId: byName('Poultry Sales'), amount: '688211.00' }] })
    // The system's ending balance: 142,296 + receipts - disbursements, whatever the sheet's G column says.
    expect(14229600 + result.debit - result.credit).toBe(-1964800)
    expect(plan.sheetEnding!.cents - (14229600 + result.debit - result.credit)).toBe(10000 + 1086800)
  })

  test('the versions the person ticks', () => {
    const choices = none()
    choices.useReceiptsVersion = new Set(['769', '878'])
    choices.addFromReceipts = new Set(['879'])
    const result = buildImport(plan, categories, choices)
    expect(result.entries.filter((entry) => entry.entryType === 'receipt').map((entry) => [entry.orNo, entry.lines[0].amount])).toEqual([
      ['768', '688211.00'], ['769', '100000.00'], ['878', '75868.12'], ['879', '33913.21'],
    ])
    expect(result.entries.find((entry) => entry.orNo === '769')!.source).toBe('Row 6 (Cash receipts row 6)')
    expect(result.entries.at(-1)).toMatchObject({ source: 'Cash receipts row 9', entryDate: '2026-10-01', particulars: 'PCIC' })
  })

  test('a header with no category waits until it is matched', () => {
    const fewer = categories.filter((item) => item.name !== 'Commission')
    const result = buildImport(plan, fewer, none())
    expect(result.unresolved.map((column) => column.header)).toEqual(['comission'])
    const mapped = buildImport(plan, fewer, { ...none(), columnMap: new Map([[headerKey('comission'), byName('Misc')]]) })
    expect(mapped.unresolved).toEqual([])
    expect(mapped.byCategory.get(byName('Misc'))).toBe(790 * 100 + 97400)
  })
})

describe('Cash Ledger import: finding the headers', () => {
  const FIELDS: Cell[] = ['Date', 'Particulars', 'OR#', 'Debit', 'CV#', 'Credit', 'Balance']
  const book = (sheets: Record<string, Grid>, merges = {}) => ({ fileName: 'anything at all.xls', sheetNames: Object.keys(sheets), sheets, date1904: false, merges })
  const options = { categories }

  // The Ledger tab's own Excel export: no blank column between income and expenses.
  const exported: Grid = [
    ['', 'TOTALS', '', 500, '', 120, 1380, '', 500, 0, 120, 0],
    [...FIELDS, '', 'Share Capital', 'Poultry Sales', 'Transpo', 'Misc'],
    ['', 'Beginning balance', '', '', '', '', 1000],
    [46023, 'Ana', '1', 500, '', '', 1500, '', 500, '', '', ''],
    [46024, 'Ben', '', '', '7', 120, 1380, '', '', '', 120, ''],
  ]

  test('income and expense told apart by category name when no blank column separates them', () => {
    const plan = planImport(book({ 'LEDGER 2026': exported }), 2026, options)
    expect(plan.columns.map((column) => [column.header, column.type])).toEqual([['Share Capital', 'income'], ['Poultry Sales', 'income'], ['Transpo', 'expense'], ['Misc', 'expense']])
    const result = buildImport(plan, categories, none())
    expect([plan.beginningCents, plan.beginningCell, result.debit, result.credit, result.unresolved]).toEqual([100000, 'G3', 50000, 12000, []])
    expect([plan.balanceBreaks, plan.typedMismatch, plan.errors]).toEqual([[], [], []])
  })

  test('any sheet name, row and column; case, spaces, line breaks and merged cells ignored', () => {
    const grid: Grid = [
      ['ACIFAC'], [], [],
      [null, ' DATE ', 'PARTICULARS', 'O.R. No.', null, 'INCOME', null, 'EXPENSES', null, 'balance'],
      [null, null, null, null, null, 'share\n CAPITAL', 'poultry  sales', 'TRANSPO', 'misc', null],
      [null, null, 'Beginning Balance', null, null, null, null, null, null, 10],
      [null, 46023, 'Ana', 5, null, 20, null, null, null, 30],
      [null, null, 'TOTAL', null, null, 20, null, null, null, null],
    ]
    const merges = { Sheet1: [1, 2, 3, 9].map((c) => ({ s: { r: 3, c }, e: { r: 4, c } })) }
    expect(findLedgerMatches(book({ Notes: [['hello']], Sheet1: grid }, merges), categories)).toEqual([{ sheetName: 'Sheet1', headerRow: 5 }])
    const plan = planImport(book({ Notes: [['hello']], Sheet1: grid }, merges), 2026, options)
    expect(plan).toMatchObject({ ledgerSheet: 'Sheet1', headerRow: 5, sheetYear: 2026, beginningCents: 1000, beginningCell: 'J6' })
    expect(plan.rows.map((row) => [row.sheetRow, row.orNo, row.income])).toEqual([[7, '5', [{ key: 'sharecapital', cents: 2000 }]]])
    expect(plan.skipped).toEqual([{ sheetRow: 8, text: 'TOTAL', reason: 'Row of totals' }])
  })

  test('every sheet with the headers is offered; a list of receipts is not one', () => {
    const receipts: Grid = [['Date', 'Particulars', 'OR#', 'Amount', 'Share Capital', 'Poultry Sales'], [46023, 'Ana', 1, 500, 500, null]]
    const both = book({ A: exported, 'Cash receipts': receipts, B: exported.slice(1) })
    expect(findLedgerMatches(both, categories)).toEqual([{ sheetName: 'A', headerRow: 2 }, { sheetName: 'B', headerRow: 1 }])
    expect(planImport(both, 2026, { ...options, sheet: 'B' })).toMatchObject({ ledgerSheet: 'B', headerRow: 1, receiptsSheet: 'Cash receipts' })
  })

  test('an unknown header waits for a category or to be left out; labels and stray totals are ignored', () => {
    const grid = exported.map((row) => [...row])
    grid[1].push('Fuel for truck', 'expenses', 4355159.27, 'Checked by')
    grid[4].push(30, null, null, 'M. Cruz')
    const file = book({ X: grid })
    const plan = planImport(file, 2026, options)
    expect(buildImport(plan, categories, none()).unresolved.map((column) => [column.header, column.type, column.col])).toEqual([['Fuel for truck', 'expense', 12]])
    const mapped = buildImport(planImport(file, 2026, { ...options, roles: new Map([[12, byName('Misc')]]) }), categories, none())
    expect([mapped.unresolved, mapped.credit]).toEqual([[], 15000])
    const left = buildImport(planImport(file, 2026, { ...options, roles: new Map([[12, 'skip' as const]]) }), categories, none())
    expect([left.unresolved, left.credit]).toEqual([[], 12000])
  })

  test('headers it cannot match: what was expected and found, then every column set by hand', () => {
    const file = book({ Libro: [['Petsa', 'Kanino', 'Pumasok', 'Lumabas'], [46023, 'Ana', 500, null], [46024, 'Ben', null, 120]] })
    expect(findLedgerMatches(file, categories)).toEqual([])
    expect(() => planImport(file, 2026, options)).toThrow(/Expected: .*Found: "Libro", row 1: Petsa \| Kanino/)
    expect(headerProblem(file, categories).expected).toContain('Share Capital')
    expect(guessHeader(file, categories)).toEqual({ sheetName: 'Libro', headerRow: 1 })
    const roles = new Map<number, 'date' | 'particulars' | number>([[0, 'date']])
    expect(() => planImport(file, 2026, { ...options, sheet: 'Libro', headerRow: 1, roles })).toThrow('Still to choose: Particulars.')
    roles.set(1, 'particulars').set(2, byName('Share Capital')).set(3, byName('Transpo'))
    expect(describeColumns(file, 'Libro', 1, roles, categories).map((column) => [column.letter, column.role, column.samples[0]])).toEqual([
      ['A', 'date', '2026-01-01'], ['B', 'particulars', 'Ana'], ['C', byName('Share Capital'), '500'], ['D', byName('Transpo'), '120'],
    ])
    const result = buildImport(planImport(file, 2026, { ...options, sheet: 'Libro', headerRow: 1, roles }), categories, none())
    expect([result.receipts, result.disbursements, result.debit, result.credit, result.unresolved]).toEqual([1, 1, 50000, 12000, []])
  })

  test("Ms. A's layout reads the same with the category names known", () => {
    expect(buildImport(planImport(workbook(), 2026, options), categories, none())).toEqual(buildImport(planImport(workbook(), 2026), categories, none()))
  })
})

describe('Cash Ledger import: adding a file to a ledger that has entries', () => {
  const HEAD: Cell[] = ['Date', 'Particulars', 'OR#', 'Debit', 'CV#', 'Credit', 'Balance', '', 'Share Capital', 'Poultry Sales', 'Transpo', 'Misc']
  const SEP = 46266 // 2026-09-01
  const OCT = SEP + 30
  const september: Grid = [
    [SEP, 'Ana', 1, 500, null, null, 1500, null, 500],
    [SEP + 1, 'Ben', null, null, null, 120, 1380, null, null, null, 120],
    [SEP + 1, 'Cora', null, null, 7, 80, 1300, null, null, null, null, 80],
  ]
  const october: Grid = [
    [OCT, 'Dan', 2, 300, null, null, 1600, null, null, 300],
    [OCT + 61, 'Ben', null, null, null, 120, 1480, null, null, null, 120],
  ]
  const read = (beginning: number, ...rows: Grid[]) => {
    const plan = planImport({ fileName: 'new.xlsx', sheetNames: ['Sheet1'], sheets: { Sheet1: [HEAD, [null, 'Beginning balance', null, null, null, null, beginning], ...rows.flat()] }, date1904: false }, 2026, { categories })
    expect(plan.errors).toEqual([])
    return { plan, result: buildImport(plan, categories, none()) }
  }
  const saved = (entries: ImportEntryInput[]) => entries.map((entry, index) => ({ ...entry, id: index + 1 }) as unknown as LedgerEntry)
  const ledger = saved(read(1000, september).result.entries)

  test('a file of the next months is added whole and begins with the ledger balance, not the year beginning', () => {
    const { plan, result } = read(1300, october)
    const added = leaveOutExisting(result, ledger)
    expect([added.existing, added.result.entries.length, added.result.debit, added.result.credit]).toEqual([[], 2, 30000, 12000])
    expect(monthSpan(added.result.entries.map((entry) => entry.entryDate))).toBe('October to December')
    expect(fileStart(plan, result.entries, ledger, 100000)).toEqual({ date: '2026-10-01', continues: true, ledgerCents: 130000, agrees: true })
    expect(fileStart(read(1250, october).plan, result.entries, ledger, 100000)).toMatchObject({ continues: true, ledgerCents: 130000, agrees: false })
  })

  test('a file with the earlier months too adds only the new entries', () => {
    const { plan, result } = read(1000, september, october)
    const added = leaveOutExisting(result, ledger)
    expect(added.existing.map((item) => [item.entry.particulars, item.match])).toEqual([['Ana', 'same'], ['Cora', 'same'], ['Ben', 'alike']])
    expect(added.result.entries.map((entry) => entry.particulars)).toEqual(['Dan', 'Ben'])
    expect([added.result.receipts, added.result.disbursements, added.result.byCategory]).toEqual([1, 1, new Map([[byName('Poultry Sales'), 30000], [byName('Transpo'), 12000]])])
    expect(fileStart(plan, result.entries, ledger, 100000)).toMatchObject({ continues: false, agrees: true })
    expect(leaveOutExisting(read(1000, september).result, ledger).result.entries).toEqual([])
  })

  test('a number used for something else keeps the ledger entry; equal payments count one by one', () => {
    const { result } = read(1000, [
      [SEP, 'Ana', 1, 900, null, null, null, null, 900],
      september[1], september[1],
    ])
    const first = leaveOutExisting(result, ledger)
    expect(first.existing.map((item) => item.match)).toEqual(['differs', 'alike'])
    expect(first.result.entries.map((entry) => entry.source)).toEqual(['Row 5'])
    const both = leaveOutExisting(result, ledger, new Set(['Row 3', 'Row 4']))
    expect(both.result.entries.map((entry) => entry.source)).toEqual(['Row 4', 'Row 5'])
    // Alike but numbered differently: two entries.
    const other = read(1000, [[SEP + 1, 'Cora', null, null, 8, 80, null, null, null, null, null, 80]])
    expect(leaveOutExisting(other.result, ledger).existing).toEqual([])
  })
})
