import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { convertMinor } from '@/domain/money';
import { applyCrossFxEdit, initialCrossFx, type CrossFxEdit, type CrossFxState } from './crossFx';

const C = { debtCurrency: 'USD', walletCurrency: 'TJS' } as const;
const state = (over: Partial<CrossFxState> = {}): CrossFxState => ({ debtMinor: 10_000, walletMinor: 115_000, rate: 11.5, ...over });

describe('applyCrossFxEdit: сумма в валюте долга — якорь', () => {
  it('правка суммы долга пересчитывает списание по курсу; курс не меняется', () => {
    expect(applyCrossFxEdit(state({ debtMinor: null, walletMinor: null }), { field: 'debt', minor: 10_000 }, C)).toEqual({ debtMinor: 10_000, walletMinor: 115_000, rate: 11.5 });
    expect(applyCrossFxEdit(state(), { field: 'debt', minor: 20_000 }, C)).toEqual({ debtMinor: 20_000, walletMinor: 230_000, rate: 11.5 });
  });

  it('правка курса пересчитывает списание, сумма долга не меняется', () => {
    expect(applyCrossFxEdit(state(), { field: 'rate', rate: 12 }, C)).toEqual({ debtMinor: 10_000, walletMinor: 120_000, rate: 12 });
  });

  it('правка списания остаётся ровно как введена; курс — производная; сумма долга не меняется', () => {
    expect(applyCrossFxEdit(state(), { field: 'wallet', minor: 120_000 }, C)).toEqual({ debtMinor: 10_000, walletMinor: 120_000, rate: 12 });
    expect(applyCrossFxEdit(state(), { field: 'wallet', minor: 115_050 }, C)).toEqual({ debtMinor: 10_000, walletMinor: 115_050, rate: 11.505 });
  });

  it('без курса правка суммы долга не трогает списание', () => {
    expect(applyCrossFxEdit(state({ rate: null, walletMinor: 500 }), { field: 'debt', minor: 100 }, C)).toEqual({ debtMinor: 100, walletMinor: 500, rate: null });
  });

  it('без суммы долга правка списания курс не выводит', () => {
    expect(applyCrossFxEdit(state({ debtMinor: null, walletMinor: null }), { field: 'wallet', minor: 500 }, C)).toEqual({ debtMinor: null, walletMinor: 500, rate: 11.5 });
  });

  it('очистка суммы долга при известном курсе очищает списание; очистка курса оставляет списание', () => {
    expect(applyCrossFxEdit(state(), { field: 'debt', minor: null }, C)).toEqual({ debtMinor: null, walletMinor: null, rate: 11.5 });
    expect(applyCrossFxEdit(state(), { field: 'rate', rate: null }, C)).toEqual({ debtMinor: 10_000, walletMinor: 115_000, rate: null });
  });

  it('валюты с разной точностью: 1000 иен (без копеек) по 0,07 с. = 70,00 с.; 77 с. за 1000 иен → курс 0,077', () => {
    const jpy = { debtCurrency: 'JPY', walletCurrency: 'TJS' } as const;
    expect(applyCrossFxEdit({ debtMinor: null, walletMinor: null, rate: 0.07 }, { field: 'debt', minor: 1000 }, jpy)).toEqual({ debtMinor: 1000, walletMinor: 7000, rate: 0.07 });
    expect(applyCrossFxEdit({ debtMinor: 1000, walletMinor: 7000, rate: 0.07 }, { field: 'wallet', minor: 7700 }, jpy)).toEqual({ debtMinor: 1000, walletMinor: 7700, rate: 0.077 });
  });

  it('курс, который не помещается в 10 знаков, считается неизвестным, а не нулём', () => {
    const s = applyCrossFxEdit(state({ debtMinor: 1_000_000_000_000, walletMinor: null }), { field: 'wallet', minor: 1 }, C);
    expect(s.rate).toBeNull();
    expect(s.walletMinor).toBe(1);
  });

  it('слишком большая сумма при пересчёте не роняет форму: списание остаётся прежним', () => {
    const s = applyCrossFxEdit(state({ rate: 1e18 }), { field: 'debt', minor: 9_000_000_000_000 }, C);
    expect(s.debtMinor).toBe(9_000_000_000_000);
    expect(s.walletMinor).toBe(115_000);
  });
});

describe('initialCrossFx', () => {
  it('сумма долга + курс → списание по курсу', () => {
    expect(initialCrossFx(10_000, 11.5, C)).toEqual({ debtMinor: 10_000, walletMinor: 115_000, rate: 11.5 });
  });
  it('нет суммы или нет курса — списания нет', () => {
    expect(initialCrossFx(null, 11.5, C)).toEqual({ debtMinor: null, walletMinor: null, rate: 11.5 });
    expect(initialCrossFx(10_000, null, C)).toEqual({ debtMinor: 10_000, walletMinor: null, rate: null });
  });
});

describe('свойства: любая последовательность правок', () => {
  const amount = fc.option(fc.integer({ min: 1, max: 1_000_000_000 }), { nil: null });
  const edit: fc.Arbitrary<CrossFxEdit> = fc.oneof(
    fc.record({ field: fc.constant('debt' as const), minor: amount }),
    fc.record({ field: fc.constant('wallet' as const), minor: amount }),
    fc.record({ field: fc.constant('rate' as const), rate: fc.option(fc.integer({ min: 1, max: 10_000_000 }).map((n) => n / 10_000), { nil: null }) }),
  );

  it('сумма долга меняется только своей правкой; правленное поле остаётся как введено; списание по курсу после правки суммы', () => {
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 15 }), (edits) => {
        let s: CrossFxState = { debtMinor: null, walletMinor: null, rate: null };
        for (const e of edits) {
          const before = s;
          s = applyCrossFxEdit(s, e, C);
          if (e.field === 'debt') {
            expect(s.debtMinor).toBe(e.minor);
            if (e.minor !== null && s.rate !== null) {
              // огромный курс (выведенный из суммы в 1 минорную единицу) может не пересчитаться: тогда списание остаётся прежним
              let expected: number | undefined;
              try {
                expected = convertMinor(e.minor, 'USD', 'TJS', s.rate);
              } catch (err) {
                if (!(err instanceof RangeError)) throw err;
              }
              expect(s.walletMinor).toBe(expected ?? before.walletMinor);
            }
          } else {
            expect(s.debtMinor).toBe(before.debtMinor);
          }
          if (e.field === 'wallet') expect(s.walletMinor).toBe(e.minor);
          if (e.field === 'rate') expect(s.rate).toBe(e.rate);
        }
      }),
    );
  });
});
