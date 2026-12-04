/**
 * What a capable developer (or agent) writes when rewriting the pumpkin
 * pricing spreadsheet WITHOUT being able to ask it anything.
 *
 * It looks right. It passes the obvious unit tests. It is wrong in ways only
 * the dead spreadsheet knows about. Kept as the "before" for the demo.
 */
export interface Order {
  quantity: number;
  unitPrice: number;
  tier: string | null;
  orderDate: string; // ISO
  returnedUnits: number;
}

const round = (x: number, dp: number) => Math.round(x * 10 ** dp) / 10 ** dp;

export function priceOrder(o: Order) {
  const subtotal = round(o.quantity * o.unitPrice, 2);
  const tierDiscountRate = o.tier === "gold" ? 0.1 : o.tier === "silver" ? 0.05 : 0;
  const volumeDiscountRate = o.quantity > 1000 ? 0.03 : 0;
  const discountAmount = round(subtotal * (tierDiscountRate + volumeDiscountRate), 2);
  const damageCredit = round(-o.returnedUnits * o.unitPrice * 0.5, 0);
  const orderTotal = round(subtotal - discountAmount + damageCredit, 2);
  // UTC throughout: an ISO date parses as midnight UTC, so reading it back with
  // local getters (or building the due date in local time) would shift the month
  // end by a day for anyone west of Greenwich. A capable developer gets this
  // right; the lie this rewrite still tells is the rounding, below.
  const d = new Date(`${o.orderDate}T00:00:00Z`);
  const paymentDue = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
  const freeShipping = orderTotal >= 500;
  return { subtotal, tierDiscountRate, volumeDiscountRate, discountAmount, damageCredit, orderTotal, paymentDue, freeShipping };
}
