import { exponentOf } from './currency';
import type { DebtPayment } from './debts';
import { convertMinor, FX_RATE_DECIMALS } from './money';
import type { CurrencyCode, Debt, DebtDirection, Minor } from './types';

/**
 * Кросс-валютные долги: курс займа, справочная курсовая разница и расчёт взаимозачёта в разных валютах. Чистые функции.
 * Курсовая разница нигде не хранится и в доходы/расходы/бюджеты не входит — это только подсказка на экране долга.
 */

/** Курс займа: base за 1 единицу валюты долга. */
export type LoanRate = { base: CurrencyCode; rate: number };

type FxLine = Pick<DebtPayment, 'amountMinor' | 'baseAmountMinor' | 'baseCurrency'>;
type FxDiff = { baseCurrency: CurrencyCode; diffMinor: number };

const roundRate = (rate: number): number => Number(rate.toFixed(FX_RATE_DECIMALS));

/**
 * Курс займа = средневзвешенный: выдачи с движением денег берут курс из своего снимка в базовой валюте, «бумажная» часть
 * (сумма долга минус выданное деньгами) — по курсу из полей долга. null — курс неизвестен: выдачи в разных базовых валютах,
 * база курса долга не совпадает с базой выдач, есть бумажная часть без курса или нет ни выдач, ни курса.
 */
export function loanRateOf(
  debt: Pick<Debt, 'principalMinor' | 'currency' | 'loanFxRate' | 'loanFxBase'>,
  entries: readonly FxLine[],
): LoanRate | null {
  const priced = entries.filter((e) => typeof e.baseCurrency === 'string' && e.baseAmountMinor !== undefined);
  if (priced.length !== entries.length) return null; // выдача без снимка — курс по ней неизвестен
  const bases = new Set(priced.map((e) => e.baseCurrency));
  if (bases.size > 1) return null;
  const entriesBase = priced[0]?.baseCurrency;
  const issued = priced.reduce((a, e) => a + e.amountMinor, 0);
  const paper = Math.max(0, debt.principalMinor - issued);
  const ownRate = debt.loanFxRate;
  const ownBase = debt.loanFxBase;
  const hasOwn = typeof ownRate === 'number' && ownRate > 0 && typeof ownBase === 'string';
  if (paper > 0 && !hasOwn) return null;
  if (hasOwn && entriesBase !== undefined && ownBase !== entriesBase) return null;
  const base = entriesBase ?? (hasOwn ? ownBase : undefined);
  if (base === undefined) return null;
  const paperBase = paper > 0 && hasOwn ? convertMinor(paper, debt.currency, base, ownRate) : 0;
  const baseTotal = priced.reduce((a, e) => a + (e.baseAmountMinor ?? 0), 0) + paperBase;
  const debtTotal = issued + paper;
  if (debtTotal <= 0) return null;
  // base за 1 ЕДИНИЦУ валюты долга: суммы в минорных единицах приводим к основным (у JPY и KRW их нет)
  const rate = baseTotal / 10 ** exponentOf(base) / (debtTotal / 10 ** exponentOf(debt.currency));
  return { base, rate: roundRate(rate) };
}

/**
 * Курсовая разница одного платежа в базовой валюте: во сколько базы обошёлся платёж против суммы, что стоила та же часть долга
 * по курсу займа. Я должен (borrowed): взял по loanBase, отдал paidBase — разница loanBase − paidBase (минус — потеря).
 * Мне должны (lent): paidBase − loanBase (плюс — выгода). null — разницу показать нельзя.
 */
export function paymentFxDiff(a: {
  direction: DebtDirection;
  debtCurrency: CurrencyCode;
  payment: Partial<FxLine> & Pick<FxLine, 'amountMinor'>;
  loan: LoanRate | null;
}): FxDiff | null {
  const { loan, payment } = a;
  if (loan === null || a.debtCurrency === loan.base) return null;
  if (payment.baseAmountMinor === undefined || payment.baseCurrency !== loan.base) return null;
  const loanBase = convertMinor(payment.amountMinor, a.debtCurrency, loan.base, loan.rate);
  const diffMinor = a.direction === 'borrowed' ? loanBase - payment.baseAmountMinor : payment.baseAmountMinor - loanBase;
  return { baseCurrency: loan.base, diffMinor };
}

/** Курсовая разница по долгу: сумма по платежам, для которых она вычислима; null — вычислимых нет. */
export function debtFxDiff(a: {
  direction: DebtDirection;
  debtCurrency: CurrencyCode;
  payments: readonly DebtPayment[];
  loan: LoanRate | null;
}): FxDiff | null {
  let total = 0;
  let base: CurrencyCode | null = null;
  for (const payment of a.payments) {
    const d = paymentFxDiff({ direction: a.direction, debtCurrency: a.debtCurrency, payment, loan: a.loan });
    if (d === null) continue;
    total += d.diffMinor;
    base = d.baseCurrency;
  }
  return base === null ? null : { baseCurrency: base, diffMinor: total };
}

/**
 * Один шаг взаимозачёта «мне должны» (lent, валюта X) против «я должен» (borrowed, валюта Y) по курсу rate (Y за 1 X) через один
 * кошелёк в валюте X или Y. Меньшая сторона закрывается целиком, большая уменьшается на эквивалент. Сумма кошелька одна на оба
 * платежа (деньги на кошельке не меняются). null — шаг невозможен: валюты совпадают, кошелёк не в этой паре, сумма округляется в 0.
 */
export function planCrossNetting(i: {
  lentRemainingMinor: Minor;
  borrowedRemainingMinor: Minor;
  lentCurrency: CurrencyCode;
  borrowedCurrency: CurrencyCode;
  walletCurrency: CurrencyCode;
  rate: number;
}): { walletAmountMinor: Minor; lentAmountMinor: Minor; borrowedAmountMinor: Minor } | null {
  const { lentCurrency: x, borrowedCurrency: y, lentRemainingMinor: remL, borrowedRemainingMinor: remB } = i;
  if (x === y || (i.walletCurrency !== x && i.walletCurrency !== y)) return null;
  if (!(remL > 0) || !(remB > 0) || !Number.isFinite(i.rate) || i.rate <= 0) return null;
  let lent = remL;
  let borrowed = convertMinor(remL, x, y, i.rate);
  if (borrowed > remB) {
    borrowed = remB;
    lent = Math.min(remL, convertMinor(remB, y, x, 1 / i.rate));
  }
  if (lent <= 0 || borrowed <= 0) return null;
  return { walletAmountMinor: i.walletCurrency === x ? lent : borrowed, lentAmountMinor: lent, borrowedAmountMinor: borrowed };
}
