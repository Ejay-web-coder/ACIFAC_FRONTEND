import { describe, expect, test } from 'vitest'
import {
  balanceBeforePosition, buildRows, monthlyByCategory, monthlySummary, nextNumber, numberGaps, periodBalances, periodBounds, rowsInPeriod, totalsByCategory,
} from '../../src/cash-ledger/calc'
import { centsToText, cleanAmountTyping, formatAmount, formatAmountTyping, parseCents } from '../../src/cash-ledger/money'
import type { LedgerEntry } from '../../src/cash-ledger/api'

let nextId = 1
const entry = (entryDate: string, entryType: LedgerEntry['entryType'], lines: Array<[number, string]>, extra: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id: nextId++, yearId: 1, entryDate, entryType, particulars: 'X', orNo: null, cvNo: null, remarks: null, importId: null,
  createdBy: null, updatedBy: null, createdAt: '', updatedAt: '', lines: lines.map(([categoryId, amount]) => ({ categoryId, amount })), ...extra,
})

describe('Cash Ledger money', () => {
  test('exact centavos, shown as 1,234,567.89', () => {
    expect(parseCents('1,500')).toBe(150000)
    expect(parseCents('₱ 1,234,567.89')).toBe(123456789)
    expect(parseCents('0.10')).toBe(10)
    expect(parseCents('1.005')).toBeNull()
    expect(parseCents('abc')).toBeNull()
    expect(formatAmount(123456789)).toBe('1,234,567.89')
    expect(formatAmount(-5)).toBe('-0.05')
    expect(centsToText(150050)).toBe('1500.50')
    // Adding 0.1 + 0.2 in centavos never shows floating-point noise.
    expect(formatAmount((parseCents('0.1') ?? 0) + (parseCents('0.2') ?? 0))).toBe('0.30')
  })

  test('the amount box keeps what can be an amount and formats it on leaving', () => {
    expect(cleanAmountTyping('1,5a00.456')).toBe('1,500.45')
    expect(formatAmountTyping('1500')).toBe('1,500.00')
    expect(formatAmountTyping('1,500.5')).toBe('1,500.50')
    expect(formatAmountTyping('x')).toBe('x')
  })
})

describe('Cash Ledger balances', () => {
  // From the Excel sheet: beginning 142,296.00, then a receipt and two disbursements.
  const beginning = 14229600
  const entries = [
    entry('2026-01-03', 'disbursement', [[30, '9104'], [10, '790']]),
    entry('2026-01-01', 'receipt', [[1, '688211']]),
    entry('2026-01-01', 'disbursement', [[36, '838587']]),
  ]
  const rows = buildRows(beginning, entries)

  test('ordered by date then by the order entered, with debit, credit and running balance', () => {
    expect(rows.map((row) => row.entry.id)).toEqual([entries[1].id, entries[2].id, entries[0].id])
    expect(rows.map((row) => formatAmount(row.balance))).toEqual(['830,507.00', '-8,080.00', '-17,974.00'])
    expect(rows[0].debit).toBe(68821100)
    expect(rows[2].credit).toBe(989400)
  })

  test('editing or deleting an earlier entry changes every later balance', () => {
    const edited = entries.map((item) => (item.id === entries[1].id ? { ...item, lines: [{ categoryId: 1, amount: '700000' }] } : item))
    expect(formatAmount(buildRows(beginning, edited).at(-1)!.balance)).toBe('-6,185.00')
    const deleted = entries.filter((item) => item.id !== entries[2].id)
    expect(formatAmount(buildRows(beginning, deleted).at(-1)!.balance)).toBe('820,613.00')
  })

  test('the balance before an entry: new entries go after the same day, an edited one keeps its place', () => {
    expect(balanceBeforePosition(rows, beginning, '2026-01-01', null)).toBe(14229600 + 68821100 - 83858700)
    expect(balanceBeforePosition(rows, beginning, '2026-01-01', entries[2].id)).toBe(14229600 + 68821100)
    expect(balanceBeforePosition(rows, beginning, '2025-12-31', null)).toBe(beginning)
  })

  test('category totals always equal the sum of the lines, for every category', () => {
    const totals = totalsByCategory(rows)
    const sumOfLines = rows.flatMap((row) => row.lines).reduce((sum, line) => sum + line.cents, 0)
    expect([...totals.values()].reduce((a, b) => a + b, 0)).toBe(sumOfLines)
    expect(totals.get(30)).toBe(910400)
    expect(totals.has(999)).toBe(false)
  })

  test('months and periods', () => {
    const more = buildRows(beginning, [...entries, entry('2026-03-15', 'receipt', [[2, '100.50']])])
    const months = monthlySummary(more, beginning)
    expect(months[0].receipts).toBe(68821100)
    expect(months[1]).toMatchObject({ receipts: 0, disbursements: 0, ending: months[0].ending })
    expect(months[2].ending).toBe(more.at(-1)!.balance)
    expect(monthlyByCategory(more).get(2)![2]).toBe(10050)
    expect(periodBounds({ kind: 'month', month: 2 }, 2028)).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(rowsInPeriod(more, { kind: 'month', month: 3 }, 2026)).toHaveLength(1)
    expect(periodBalances(more, beginning, { kind: 'month', month: 3 }, 2026)).toEqual({ opening: months[1].ending, closing: months[2].ending })
    expect(periodBalances(more, beginning, { kind: 'range', from: '2026-01-02', to: '2026-01-31' }, 2026).opening).toBe(rows[1].balance)
  })
})

describe('Cash Ledger OR# and CV#', () => {
  test('the next number and the gaps in the sequence', () => {
    expect(nextNumber(['768', '878', 'A-9', null])).toBe('879')
    expect(nextNumber([], '')).toBe('')
    expect(numberGaps(['768', '769', '771', '775', '776', 'X1'])).toEqual({ first: 768, last: 776, missing: 4, ranges: ['770', '772-774'] })
    expect(numberGaps([])).toMatchObject({ missing: 0, ranges: [] })
  })
})
