import { factorOf } from '@/domain/currency';
import { convertMinor, FX_RATE_DECIMALS } from '@/domain/money';
import type { CurrencyCode, Minor } from '@/domain/types';

/**
 * Три связанных поля платежа по долгу с кошелька в другой валюте: сколько погашается в валюте ДОЛГА, сколько спишется с кошелька
 * и курс (единиц валюты кошелька за 1 единицу валюты долга). Чистая модель без React: общая для разового платежа, оплаты частями,
 * выдачи и пополнения, взаимозачёта и правки операции.
 *
 * Правила пересчёта (сумма в валюте долга — якорь: остаток долга должен получиться ровно тот, что человек назвал):
 *  - правка суммы долга → списание пересчитывается по курсу;
 *  - правка курса → списание пересчитывается из суммы долга (сама сумма долга не меняется);
 *  - правка списания → остаётся ровно как введено, курс выводится из двух сумм (сумма долга не меняется).
 */
export interface CrossFxState {
  debtMinor: Minor | null;
  walletMinor: Minor | null;
  rate: number | null;
}

export type CrossFxEdit =
  | { field: 'debt'; minor: Minor | null }
  | { field: 'wallet'; minor: Minor | null }
  | { field: 'rate'; rate: number | null };

export interface CrossFxCurrencies {
  debtCurrency: CurrencyCode;
  walletCurrency: CurrencyCode;
}

const validRate = (r: number | null): r is number => r !== null && Number.isFinite(r) && r > 0;
const positive = (m: Minor | null): m is Minor => m !== null && m > 0;

/** Списание по курсу; undefined — не посчитать (сумма не помещается): форма не должна падать, списание остаётся прежним. */
function walletFor(debtMinor: Minor, rate: number, c: CrossFxCurrencies): Minor | undefined {
  try {
    return convertMinor(debtMinor, c.debtCurrency, c.walletCurrency, rate);
  } catch (e) {
    if (e instanceof RangeError) return undefined;
    throw e;
  }
}

/** Курс из двух сумм с точностью базы (10 знаков); null — курс не помещается (слишком мал) и считается неизвестным. */
function rateFromAmounts(debtMinor: Minor, walletMinor: Minor, c: CrossFxCurrencies): number | null {
  const rate = Number((walletMinor / factorOf(c.walletCurrency) / (debtMinor / factorOf(c.debtCurrency))).toFixed(FX_RATE_DECIMALS));
  return validRate(rate) ? rate : null;
}

export function applyCrossFxEdit(s: CrossFxState, e: CrossFxEdit, c: CrossFxCurrencies): CrossFxState {
  if (e.field === 'debt') {
    const next: CrossFxState = { ...s, debtMinor: e.minor };
    if (!validRate(s.rate)) return next;
    if (e.minor === null) return { ...next, walletMinor: null };
    const wallet = walletFor(e.minor, s.rate, c);
    return wallet === undefined ? next : { ...next, walletMinor: wallet };
  }
  if (e.field === 'rate') {
    const rate = validRate(e.rate) ? e.rate : null;
    const next: CrossFxState = { ...s, rate };
    if (rate === null || s.debtMinor === null) return next;
    const wallet = walletFor(s.debtMinor, rate, c);
    return wallet === undefined ? next : { ...next, walletMinor: wallet };
  }
  const next: CrossFxState = { ...s, walletMinor: e.minor };
  if (!positive(e.minor) || !positive(s.debtMinor)) return next;
  return { ...next, rate: rateFromAmounts(s.debtMinor, e.minor, c) };
}

/** Начальное состояние: сумма долга (если есть) и курс (если есть) → списание по курсу. */
export function initialCrossFx(debtMinor: Minor | null, rate: number | null, c: CrossFxCurrencies): CrossFxState {
  return applyCrossFxEdit({ debtMinor: null, walletMinor: null, rate: validRate(rate) ? rate : null }, { field: 'debt', minor: debtMinor }, c);
}
