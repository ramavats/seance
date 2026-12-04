/**
 * Pumpkin Patch Wholesale order pricing, rebuilt from the capsule.
 *
 * Nothing here was written from memory or from how pricing "should" work. Every
 * rule below came from the `pumpkin-pricing` capsule: the formulas from
 * `explain_divergence`, and each boundary this file had to choose a direction on
 * from `ask_the_dead`. The calls are logged in docs/BUILD-LOG.md.
 *
 * The dead system (Pricing sheet of the deleted workbook):
 *   B9  subtotal           =ROUND(B2*B3,2)
 *   B10 tierDiscountRate   =IF(B4="gold",0.1,IF(B4="silver",0.05,0))
 *   B11 volumeDiscountRate =IF(B2>=1000,0.03,0)
 *   B12 discountAmount     =ROUND(B9*(B10+B11),2)
 *   B13 damageCredit       =ROUND(-B6*B3*0.5,0)
 *   B14 orderTotal         =ROUND(B9-B12+B13,2)
 *   B15 paymentDue         =EOMONTH(B5,1)
 *   B16 freeShipping       =B14>=500
 *
 * Each expression keeps the spreadsheet's own operand order, because the order
 * decides the answer: gold plus volume is 0.1+0.03 = 0.13000000000000003 in
 * binary floating point, and rounding a product of that is not the same as
 * rounding two separately-discounted amounts.
 *
 * Compared with the dead system by `npm run compare -- pumpkin-pricing
 * src/replacements/pumpkin-pricing/index.ts`, which the divergence hook runs on
 * every save of this file.
 */
import type { CellInput } from "../../core/capsule.js";

export interface PricedOrder {
  subtotal: number;
  tierDiscountRate: number;
  volumeDiscountRate: number;
  discountAmount: number;
  damageCredit: number;
  /** Rounded to cents, and it can be negative: see damageCredit. */
  orderTotal: number;
  /** ISO date, the last day of the month after the order's month. */
  paymentDue: string;
  freeShipping: boolean;
}

/** The threshold that earns the volume discount, inclusive (B11). */
const VOLUME_DISCOUNT_FROM = 1000;
const VOLUME_DISCOUNT_RATE = 0.03;
const TIER_DISCOUNT_RATES: Record<string, number> = { gold: 0.1, silver: 0.05 };
/** Order total that ships free, inclusive (B16). */
const FREE_SHIPPING_FROM = 500;
/** Half the unit price is credited per damaged pumpkin, as a negative (B13). */
const DAMAGE_CREDIT_SHARE = 0.5;

/**
 * Price one order, as the spreadsheet would have.
 *
 * Inputs are the capsule's input names; a missing or blank `tier` means a
 * walk-in customer, exactly as an empty B4 did.
 */
export function run(inputs: Record<string, CellInput>): PricedOrder {
  const quantity = asNumber(inputs.quantity);
  const unitPrice = asNumber(inputs.unitPrice);
  const returnedUnits = asNumber(inputs.returnedUnits);
  const tier = asText(inputs.tier);

  const subtotal = excelRound(quantity * unitPrice, 2);
  // A blank B4 is neither "gold" nor "silver", so a walk-in customer gets 0.
  const tierDiscountRate = TIER_DISCOUNT_RATES[tier] ?? 0;
  const volumeDiscountRate = quantity >= VOLUME_DISCOUNT_FROM ? VOLUME_DISCOUNT_RATE : 0;
  const discountAmount = excelRound(subtotal * (tierDiscountRate + volumeDiscountRate), 2);
  // Whole pounds, and the sign is carried into ROUND, which is what makes
  // -40.5 become -41 rather than -40.
  const damageCredit = excelRound(-returnedUnits * unitPrice * DAMAGE_CREDIT_SHARE, 0);
  const orderTotal = excelRound(subtotal - discountAmount + damageCredit, 2);
  const paymentDue = endOfNextMonth(asText(inputs.orderDate));
  const freeShipping = orderTotal >= FREE_SHIPPING_FROM;

  return {
    subtotal,
    tierDiscountRate,
    volumeDiscountRate,
    discountAmount,
    damageCredit,
    orderTotal,
    paymentDue,
    freeShipping,
  };
}

/**
 * Excel's ROUND: halves go away from zero, so ROUND(-40.5,0) = -41.
 *
 * `Math.round` ties towards positive infinity and would answer -40, which is
 * the single most expensive difference between this file and a plausible
 * rewrite: it understates every credit for damaged pumpkins by a pound.
 * Verified against the capsule for 3 returns at 27.00 (ask_the_dead).
 */
export function excelRound(value: number, places: number): number {
  const multiplier = 10 ** places;
  return value < 0 ? -Math.round(-value * multiplier) / multiplier : Math.round(value * multiplier) / multiplier;
}

/**
 * EOMONTH(date, 1): the last day of the month after this one.
 *
 * Day 0 of month+2 is the last day of month+1, so February's length and leap
 * years are the calendar's problem, not ours (2024-01-31 pays on 2024-02-29,
 * confirmed against the capsule). UTC throughout: reading an ISO date with
 * local getters would shift the month end by a day west of Greenwich.
 */
function endOfNextMonth(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month + 1, 0, 0, 0, 0)).toISOString().slice(0, 10);
}

/** A blank cell counts as 0 in arithmetic, as it did in the workbook. */
function asNumber(value: CellInput | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  return typeof value === "number" ? value : Number(value);
}

/** A blank cell reads as "", which is what makes a walk-in customer a walk-in. */
function asText(value: CellInput | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value);
}
