import { describe, expect, test } from 'vitest'
import { amountWithoutLines, changeGood, goodProblem, inventoryForEdit, saleFormStart } from '../../src/admin/components/kadiwa/saleEdit'
import type { KadiwaInventoryItem, KadiwaSale } from '../../src/app/services/authApi'

// Correcting a saved Kadiwa sale: what the form starts with.

const product = (id: string, change: Partial<KadiwaInventoryItem> = {}): KadiwaInventoryItem => ({
  id, name: id, kind: 'groceries', category: 'Groceries', sizeValue: null, sizeUnit: null, stock: 5, unit: 'pc', price: 30, costPrice: 25, reorderLevel: 1, branchId: 1, branchName: 'Main', ...change,
})
const sale = {
  id: 'S-1', saleDate: '2026-12-24', branchId: 1, branchName: 'Main', groceries: 150, vegetables: 100, meat: 200, totalExpenses: 40, expenses: [],
  items: [
    { inventoryId: 'A', name: 'A', category: 'Groceries', quantity: 2, unit: 'pc', unitPrice: 25, lineTotal: 50, unitCost: 20, lineCost: 40 },
    { inventoryId: 'GONE', name: 'Gone', category: 'Groceries', quantity: 4, unit: 'pc', unitPrice: 25, lineTotal: 100, unitCost: 10, lineCost: 40 },
  ],
  goods: [{ name: 'PORK', unit: 'KILO', category: 'Meat', price: 400, quantity: 0.5, amount: 200 }],
  memberPurchases: [{ memberId: 7, memberNumber: 'M-7', name: 'Ana', amount: 120, points: 1.2 }],
} as unknown as KadiwaSale

describe('Products of an edited sale (inventoryForEdit)', () => {
  const list = inventoryForEdit([product('B'), product('A'), product('OTHER', { branchId: 2 })], sale)
  test('the sold quantity is back in stock at the price and cost it was sold at', () => {
    expect(list.find((item) => item.id === 'A')).toMatchObject({ stock: 7, price: 25, costPrice: 20 })
    expect(list.find((item) => item.id === 'B')).toMatchObject({ stock: 5, price: 30 })
  })
  test('a product deleted since is kept, the sale comes first, other branches are left out', () => {
    expect(list.map((item) => item.id)).toEqual(['GONE', 'A', 'B'])
    expect(list[0]).toMatchObject({ stock: 4, price: 25, costPrice: 10 })
  })
})

test('the form starts with everything saved, and old amounts without lines are known', () => {
  const start = saleFormStart(sale)
  expect(start.store).toEqual({ A: '2', GONE: '4' })
  expect(start.expenses).toEqual([{ key: 1, description: 'Not itemized', amount: '40' }])
  expect(start.members[0]).toMatchObject({ member: { id: 7, memberNumber: 'M-7' }, amount: '120' })
  expect(amountWithoutLines(sale)).toBe(100)
})

test('a new quantity works out the amount again; a wrong amount is refused', () => {
  const row = saleFormStart(sale).goods[0]
  expect(changeGood(row, 'quantity', '1.5').amount).toBe('600')
  expect(changeGood(row, 'amount', '210')).toMatchObject({ quantity: '0.5', amount: '210' })
  expect(goodProblem(changeGood(row, 'amount', '0'))).not.toBe('')
  expect(goodProblem(row)).toBe('')
})
