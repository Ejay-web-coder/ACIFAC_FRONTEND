import type { KadiwaInventoryItem, KadiwaSale } from '../../../app/services/authApi';

// Editing a saved sale: what the form starts with.

const cents = (value: number) => Math.round(value * 100) / 100;
const MONEY = /^\d+(\.\d{1,2})?$/;
const QUANTITY = /^\d+(\.\d{1,4})?$/;

/** A good typed on the daily form (vendors' and scanned forms), not from the inventory. */
export interface GoodRow { key: number; name: string; unit: string; category: KadiwaInventoryItem['category']; quantity: string; price: string; amount: string }

/**
 * The branch's products as the edited sale sees them: the quantity it took is
 * back in stock, and they keep the price and cost they were sold at. A product
 * deleted from the inventory since is still there, for this sale only.
 */
export function inventoryForEdit(inventory: KadiwaInventoryItem[], sale: KadiwaSale): KadiwaInventoryItem[] {
  const sold = new Map<string, { quantity: number; item: KadiwaSale['items'][number] }>();
  for (const item of sale.items) {
    const found = sold.get(item.inventoryId);
    if (found) found.quantity = cents(found.quantity + item.quantity);
    else sold.set(item.inventoryId, { quantity: item.quantity, item });
  }
  const branch = inventory.filter((product) => product.branchId === sale.branchId);
  const known = new Set(branch.map((product) => product.id));
  const gone = [...sold.values()].filter(({ item }) => !known.has(item.inventoryId)).map(({ quantity, item }): KadiwaInventoryItem => ({
    id: item.inventoryId, name: item.name, kind: 'groceries', category: item.category, sizeValue: null, sizeUnit: null, stock: quantity, unit: item.unit,
    price: item.unitPrice, costPrice: item.unitCost, reorderLevel: 0, branchId: sale.branchId, branchName: sale.branchName,
  }));
  const products = branch.map((product) => {
    const line = sold.get(product.id);
    return line ? { ...product, stock: cents(product.stock + line.quantity), price: line.item.unitPrice, costPrice: line.item.unitCost ?? product.costPrice } : product;
  });
  // What the sale has comes first.
  return [...gone, ...products.filter((product) => sold.has(product.id)), ...products.filter((product) => !sold.has(product.id))];
}

/** Sales of older forms saved as one amount per category, with no line for it: kept as it is. */
export function amountWithoutLines(sale: KadiwaSale) {
  const lines = [...sale.goods.map((good) => good.amount), ...sale.items.map((item) => item.lineTotal)].reduce((sum, value) => sum + value, 0);
  return Math.max(0, cents(sale.groceries + sale.vegetables + sale.meat - lines));
}

export function saleFormStart(sale: KadiwaSale) {
  const store: Record<string, string> = {};
  const storePrices: Record<string, string> = {};
  for (const item of sale.items) {
    store[item.inventoryId] = String(cents(Number(store[item.inventoryId] ?? 0) + item.quantity));
    storePrices[item.inventoryId] ??= String(item.unitPrice);
  }
  // Sales saved before expenses were listed have their total only; it becomes one line.
  const expenses = sale.expenses.length ? sale.expenses : sale.totalExpenses > 0 ? [{ description: 'Not itemized', amount: sale.totalExpenses }] : [];
  return {
    saleDate: sale.saleDate, store, storePrices,
    expenses: expenses.map((line, index) => ({ key: index + 1, description: line.description, amount: String(line.amount) })),
    members: sale.memberPurchases.map((line, index) => ({ key: index + 1, member: { id: line.memberId, memberNumber: line.memberNumber, name: line.name, barangay: null }, amount: String(line.amount) })),
    goods: sale.goods.map((good, index): GoodRow => ({
      key: index + 1, name: good.name, unit: good.unit ?? '', category: good.category,
      quantity: good.quantity === null ? '' : String(good.quantity), price: good.price === null ? '' : String(good.price), amount: String(good.amount),
    })),
  };
}

/** A good with one box changed: a new quantity or price works out the amount again. */
export function changeGood(row: GoodRow, field: 'quantity' | 'price' | 'amount', value: string): GoodRow {
  const next = { ...row, [field]: value };
  if (field !== 'amount' && QUANTITY.test(next.quantity.trim()) && MONEY.test(next.price.trim())) next.amount = String(cents(Number(next.quantity) * Number(next.price)));
  return next;
}
export function goodProblem(row: GoodRow) {
  if (row.quantity.trim() && (!QUANTITY.test(row.quantity.trim()) || Number(row.quantity) <= 0)) return 'The quantity must be more than zero.';
  if (row.price.trim() && !MONEY.test(row.price.trim())) return 'Enter the price, like 60 or 62.50.';
  if (!MONEY.test(row.amount.trim()) || Number(row.amount) <= 0) return 'Enter the total amount, more than zero.';
  return '';
}
