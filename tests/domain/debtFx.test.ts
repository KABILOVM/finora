import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { debtFxDiff, loanRateOf, paymentFxDiff, planCrossNetting } from '@/domain/debtFx';
import type { DebtPayment } from '@/domain/debts';

const entry = (amountMinor: number, baseAmountMinor: number, baseCurrency = 'TJS') => ({ amountMinor, baseAmountMinor, baseCurrency });
const usdDebt = (over: Partial<Parameters<typeof loanRateOf>[0]> = {}) => ({ principalMinor: 10_000, currency: 'USD', loanFxRate: null, loanFxBase: null, ...over });

describe('loanRateOf: курс займа', () => {
  it('долг только «на бумаге» — курс из поля долга', () => {
    expect(loanRateOf(usdDebt({ loanFxRate: 11, loanFxBase: 'TJS' }), [])).toEqual({ base: 'TJS', rate: 11 });
  });
  it('две выдачи с движением денег — средневзвешенный курс', () => {
    expect(loanRateOf(usdDebt(), [entry(6_000, 66_000), entry(4_000, 46_000)])).toEqual({ base: 'TJS', rate: 11.2 });
  });
  it('выдача + бумажная часть — бумажная по курсу долга', () => {
    expect(loanRateOf(usdDebt({ loanFxRate: 12, loanFxBase: 'TJS' }), [entry(6_000, 66_000)])).toEqual({ base: 'TJS', rate: 11.4 });
  });
  it('бумажная часть есть, а курса нет — неизвестен', () => {
    expect(loanRateOf(usdDebt(), [entry(6_000, 66_000)])).toBeNull();
  });
  it('нет ни выдач, ни курса — неизвестен', () => {
    expect(loanRateOf(usdDebt(), [])).toBeNull();
  });
  it('базовые валюты выдач различаются — неизвестен', () => {
    expect(loanRateOf(usdDebt(), [entry(5_000, 55_000, 'TJS'), entry(5_000, 5_000, 'USD')])).toBeNull();
  });
  it('база курса долга не совпадает с базой выдач — неизвестен', () => {
    expect(loanRateOf(usdDebt({ loanFxRate: 1, loanFxBase: 'USD' }), [entry(6_000, 66_000, 'TJS')])).toBeNull();
  });
  it('валюты с разной точностью: 100 JPY (exp 0) за 7 TJS → 0,07 TJS за 1 JPY', () => {
    expect(loanRateOf({ principalMinor: 100, currency: 'JPY', loanFxRate: null, loanFxBase: null }, [entry(100, 700)])).toEqual({ base: 'TJS', rate: 0.07 });
  });
});

describe('paymentFxDiff / debtFxDiff: курсовая разница в базовой валюте', () => {
  const loan = { base: 'TJS', rate: 11 };
  const pay = { amountMinor: 10_000, baseAmountMinor: 115_000, baseCurrency: 'TJS' };

  it('я должен: заплатил больше базы, чем получил, — минус', () => {
    expect(paymentFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payment: pay, loan })).toEqual({ baseCurrency: 'TJS', diffMinor: -5_000 });
  });
  it('мне должны: получил больше базы, чем выдал, — плюс', () => {
    expect(paymentFxDiff({ direction: 'lent', debtCurrency: 'USD', payment: pay, loan })).toEqual({ baseCurrency: 'TJS', diffMinor: 5_000 });
  });
  it('база платежа другая — не показываем', () => {
    expect(paymentFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payment: { ...pay, baseCurrency: 'USD' }, loan })).toBeNull();
  });
  it('долг в базовой валюте — разницы нет', () => {
    expect(paymentFxDiff({ direction: 'borrowed', debtCurrency: 'TJS', payment: pay, loan: { base: 'TJS', rate: 1 } })).toBeNull();
  });
  it('нет курса займа или снимка платежа — не показываем', () => {
    expect(paymentFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payment: pay, loan: null })).toBeNull();
    expect(paymentFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payment: { amountMinor: 10_000 }, loan })).toBeNull();
  });
  it('debtFxDiff суммирует вычислимые платежи и пропускает остальные', () => {
    const p = (x: Partial<DebtPayment>): DebtPayment => ({ txId: 't', occurredOn: '2026-11-01', amountMinor: 10_000, walletAmountMinor: 1, walletCurrency: 'TJS', ...x });
    const payments = [p({ baseAmountMinor: 115_000, baseCurrency: 'TJS' }), p({ baseAmountMinor: 105_000, baseCurrency: 'TJS' }), p({})];
    expect(debtFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payments, loan })).toEqual({ baseCurrency: 'TJS', diffMinor: 0 });
  });
  it('debtFxDiff: вычислимых платежей нет — null', () => {
    expect(debtFxDiff({ direction: 'borrowed', debtCurrency: 'USD', payments: [], loan })).toBeNull();
  });
});

describe('planCrossNetting: взаимозачёт долгов в разных валютах', () => {
  const base = { lentRemainingMinor: 10_000, borrowedRemainingMinor: 100_000, lentCurrency: 'USD', borrowedCurrency: 'TJS', rate: 11 };

  it('кошелёк в валюте «мне должны»: меньшая сторона закрывается целиком', () => {
    expect(planCrossNetting({ ...base, walletCurrency: 'TJS' })).toEqual({ walletAmountMinor: 100_000, lentAmountMinor: 9_091, borrowedAmountMinor: 100_000 });
    expect(planCrossNetting({ ...base, walletCurrency: 'USD' })).toEqual({ walletAmountMinor: 9_091, lentAmountMinor: 9_091, borrowedAmountMinor: 100_000 });
  });
  it('когда закрывается сторона «мне должны»', () => {
    expect(planCrossNetting({ ...base, lentRemainingMinor: 5_000, walletCurrency: 'USD' })).toEqual({ walletAmountMinor: 5_000, lentAmountMinor: 5_000, borrowedAmountMinor: 55_000 });
  });
  it('кошелёк в третьей валюте или одинаковые валюты — null', () => {
    expect(planCrossNetting({ ...base, walletCurrency: 'EUR' })).toBeNull();
    expect(planCrossNetting({ ...base, borrowedCurrency: 'USD', walletCurrency: 'USD' })).toBeNull();
  });
  it('property: суммы > 0, не больше остатков, ровно одна сторона закрыта', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.double({ min: 0.01, max: 1000, noNaN: true }),
        fc.constantFrom('USD', 'TJS'),
        (remL, remB, rate, walletCurrency) => {
          const r = planCrossNetting({ lentRemainingMinor: remL, borrowedRemainingMinor: remB, lentCurrency: 'USD', borrowedCurrency: 'TJS', walletCurrency, rate });
          if (r === null) return;
          expect(r.lentAmountMinor).toBeGreaterThan(0);
          expect(r.borrowedAmountMinor).toBeGreaterThan(0);
          expect(r.lentAmountMinor).toBeLessThanOrEqual(remL);
          expect(r.borrowedAmountMinor).toBeLessThanOrEqual(remB);
          expect(r.lentAmountMinor === remL || r.borrowedAmountMinor === remB).toBe(true);
          expect(r.walletAmountMinor).toBe(walletCurrency === 'USD' ? r.lentAmountMinor : r.borrowedAmountMinor);
        },
      ),
    );
  });
});
