// SPDX-License-Identifier: MIT
/**
 * A TICKET'S TAX, RATE BY RATE — pure, in whole cents.
 *
 * A business has one tax rate, or up to three: food at one, drinks at
 * another. Each line is sold at one of them. Adminium works the real figures
 * out (the formulas are in `manifest.json`); this is the same arithmetic for
 * what the till shows before the answer is in, and for the demo.
 *
 *   · What is taken off falls on the lines it was taken from. The till's own
 *     discount is on the whole ticket, so each rate bears its part of it by
 *     what was sold at it; the cents left over go to rate 1.
 *   · The tax of a rate is rounded once, on what is left at that rate. Lines
 *     rounded one by one would not add up to the ticket's tax.
 *   · Prices either contain the tax (`included`) or it comes on top (`added`).
 */
export type TaxMode = 'added' | 'included';
export type RateNo = 1 | 2 | 3;
export const RATE_NOS: readonly RateNo[] = [1, 2, 3];

/** The rates in hundredths of a percent (1900 is 19 %); null where the business has none. */
export interface TaxSettings {
  rates: readonly [number, number | null, number | null];
  mode: TaxMode;
}

/** What was sold at one rate: without the tax, and the tax. */
export interface RateSum {
  no: RateNo;
  /** Hundredths of a percent. */
  bp: number;
  net: number;
  tax: number;
}

export const NO_TAX: TaxSettings = { rates: [0, null, null], mode: 'added' };

/** `a ÷ b` rounded half away from zero, on whole numbers: no float decides a half-cent. */
export const divRound = (a: number, b: number): number => (b === 0 ? 0 : a < 0 ? -divRound(-a, b) : Math.floor((2 * a + b) / (2 * b)));

/** The rate a line is really sold at: one the business has not filled in counts as the first. */
export const rateNoOf = (tax: TaxSettings, asked: RateNo | undefined): RateNo => (asked !== undefined && tax.rates[asked - 1] !== null ? asked : 1);

type Three = [number, number, number];
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** What is left of each rate's goods after `off` was taken from the whole ticket. */
export function leftOf(goods: Readonly<Three>, off: number): Three {
  const all = sum(goods);
  const second = divRound(off * goods[1], all);
  const third = divRound(off * (goods[1] + goods[2]), all) - second;
  const left2 = Math.max(0, goods[1] - second);
  const left3 = Math.max(0, goods[2] - third);
  return [Math.max(0, all - off) - left2 - left3, left2, left3];
}

/** The tax in or on what is left at a rate. */
export const taxOn = (left: number, bp: number, mode: TaxMode): number => (mode === 'included' ? divRound(left * bp, 10_000 + bp) : divRound(left * bp, 10_000));

/** Net and tax of each rate, in cents: always three, empty ones as nothing. */
export function ratesOf(left: Readonly<Three>, tax: TaxSettings): RateSum[] {
  return RATE_NOS.map((no) => {
    const bp = tax.rates[no - 1] ?? 0;
    const amount = left[no - 1]!;
    const taxed = taxOn(amount, bp, tax.mode);
    return { no, bp, net: tax.mode === 'included' ? amount - taxed : amount, tax: taxed };
  });
}

/** The rates something was sold at. */
export const usedRates = (rates: readonly RateSum[]): RateSum[] => rates.filter((one) => one.net !== 0 || one.tax !== 0);

/** One line for a rate, added up over many tickets, or taken off for a refund (`times` −1). In money, not cents. */
export function addRates(into: readonly RateSum[], more: readonly RateSum[], times: 1 | -1 = 1): RateSum[] {
  const out = into.map((one) => ({ ...one }));
  for (const one of usedRates(more)) {
    const at = out.find((x) => x.bp === one.bp);
    const add = (a: number, b: number): number => Math.round((a + times * b) * 100) / 100;
    if (at === undefined) out.push({ ...one, net: add(0, one.net), tax: add(0, one.tax) });
    else {
      at.net = add(at.net, one.net);
      at.tax = add(at.tax, one.tax);
    }
  }
  return out.sort((a, b) => a.no - b.no || a.bp - b.bp);
}

type Cell = unknown;
const num = (value: Cell): number => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const none = (value: Cell): boolean => value === null || value === undefined || value === '';

/** The rates a settings row or a ticket's row carries. */
export const taxOfRow = (row: Readonly<Record<string, Cell>>): TaxSettings => ({
  rates: [num(row['tax_rate_bp']), none(row['tax_rate_2_bp']) ? null : num(row['tax_rate_2_bp']), none(row['tax_rate_3_bp']) ? null : num(row['tax_rate_3_bp'])],
  mode: row['tax_mode'] === 'included' ? 'included' : 'added',
});

/** The rate a line's row says it was sold at; nothing on a gift card load. */
export const rateOfRow = (row: Readonly<Record<string, Cell>>): { rateNo?: RateNo } => {
  const no = num(row['rate_no']);
  return no === 1 || no === 2 || no === 3 ? { rateNo: no } : {};
};

/** Net and tax of each rate, as Adminium worked them out for a ticket (or, with the ticket's rates, for a refund). In money. */
export const ratesOfRow = (row: Readonly<Record<string, Cell>>, tax: TaxSettings = taxOfRow(row)): RateSum[] =>
  usedRates(RATE_NOS.map((no) => ({ no, bp: tax.rates[no - 1] ?? 0, net: num(row[`net_${String(no)}`]), tax: num(row[`tax_${String(no)}`]) })));

/** What a sale holds of each rate, all in cents: what the refund arithmetic starts from. */
export interface SoldAt {
  /** What was sold before reductions, by rate. */
  goods: Readonly<Three>;
  net: Readonly<Three>;
  tax: Readonly<Three>;
}

/**
 * WHAT GOING BACK COMES TO, RATE BY RATE, for a ticket with several rates.
 * `before` and `now`: the goods that had gone back, and those with this
 * refund. `paidBack`: what had been paid back. `amount`: what this refund
 * pays, where Adminium has said it (Offers prices the rest again); otherwise
 * the goods' own share of what was paid.
 *
 * The money is put where the goods came back, then wherever is still room:
 * a rate never gives back more than it took, over all refunds together.
 */
export function refundRates(sold: SoldAt, before: Readonly<Three>, back: Readonly<Three>, paidBack: number, amount?: number): { amount: number; rates: { no: RateNo; net: number; tax: number }[] } {
  const cap = RATE_NOS.map((no) => sold.net[no - 1]! + sold.tax[no - 1]!) as Three;
  const ownOf = (goods: Readonly<Three>): Three => goods.map((g, i) => divRound(cap[i]! * g, sold.goods[i]!)) as Three;
  const place = (paid: number, goods: Readonly<Three>): Three => {
    const own = ownOf(goods);
    const room = cap.map((c, i) => (goods[i]! > 0 ? c : 0));
    const p1 = Math.min(room[0]!, Math.max(0, paid - own[1] - own[2]));
    const p2 = Math.min(room[1]!, Math.max(0, paid - p1 - own[2]));
    const first = Math.min(cap[0], p1 + Math.max(0, paid - p1 - p2 - cap[2]));
    const second = Math.min(cap[1], p2 + Math.max(0, paid - first - p2 - cap[2]));
    return [first, second, paid - first - second];
  };
  // More back than was sold comes to more than was paid: Adminium refuses it.
  before = before.map((g, i) => Math.min(g, sold.goods[i]!)) as Three;
  const now = before.map((g, i) => g + back[i]!) as Three;
  // What is back in all, less what was really paid back: a cent an earlier refund rounded away, or one that failed, is made good.
  const pays = amount ?? Math.max(0, sum(ownOf(now)) - paidBack);
  const was = place(paidBack, before);
  const is = place(paidBack + pays, now);
  return {
    amount: pays,
    rates: RATE_NOS.map((no) => {
      const i = no - 1;
      const tax = divRound(is[i]! * sold.tax[i]!, cap[i]!) - divRound(was[i]! * sold.tax[i]!, cap[i]!);
      return { no, net: is[i]! - was[i]! - tax, tax };
    }),
  };
}
