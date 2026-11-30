import { createElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { RateServiceProvider } from '@/rates/hooks';
import { NOW, makeTable, stubProvider } from '@/rates/__fixtures__/testkit';
import { act, renderHook } from '@/rates/__fixtures__/reactTestkit';
import { createRateService } from '@/rates/service';
import { createMemoryRateStorage } from '@/rates/storage';
import { useCrossFx } from './useCrossFx';

/** Курсы: 1 $ = 10,95 с., 1 € = 12,78 с. (makeTable), тенге нет совсем. */
async function service() {
  const s = createRateService({ providers: [stubProvider('nbt', () => makeTable())], storage: createMemoryRateStorage(), now: () => NOW });
  await s.refresh();
  return s;
}
const wrapperOf = (s: Awaited<ReturnType<typeof service>>) => ({ children }: { children?: ReactNode }) =>
  createElement(RateServiceProvider, { service: s, autoRefresh: false }, children);

describe('useCrossFx: три поля платежа в чужой валюте', () => {
  it('курс берётся из сервиса: сумма долга → списание; правка курса и списания — как в модели', async () => {
    const s = await service();
    const { result } = renderHook(() => useCrossFx('USD', { currency: 'TJS' }, 10_000), { wrapper: wrapperOf(s) });
    expect(result.current.rateStatus).toBe('ok');
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 109_500, rate: 10.95 });
    expect(result.current.rateText).toBe('10,95');

    act(() => result.current.edit({ field: 'debt', minor: 20_000 }));
    expect(result.current.state).toEqual({ debtMinor: 20_000, walletMinor: 219_000, rate: 10.95 });

    act(() => result.current.setRateText('11'));
    expect(result.current.state).toEqual({ debtMinor: 20_000, walletMinor: 220_000, rate: 11 });
    expect(result.current.rateText).toBe('11');

    act(() => result.current.edit({ field: 'wallet', minor: 240_000 }));
    expect(result.current.state).toEqual({ debtMinor: 20_000, walletMinor: 240_000, rate: 12 });
    expect(result.current.rateText).toBe('12');
  });

  it('resolve: готовые суммы; без суммы долга или со списанием 0 — понятная ошибка', async () => {
    const s = await service();
    const { result } = renderHook(() => useCrossFx('USD', { currency: 'TJS' }), { wrapper: wrapperOf(s) });
    expect(result.current.resolve()).toEqual({ ok: false, error: 'Укажите сумму в валюте долга' });
    act(() => result.current.edit({ field: 'debt', minor: 10_000 }));
    const r = result.current.resolve();
    expect(r).toMatchObject({ ok: true, debtMinor: 10_000, walletMinor: 109_500 });
    act(() => result.current.edit({ field: 'wallet', minor: null }));
    expect(result.current.resolve()).toMatchObject({ ok: false });
  });

  it('курса нет совсем: статус missing, суммы вводятся руками; введённый курс запоминается при сохранении', async () => {
    const s = await service();
    const { result } = renderHook(() => useCrossFx('USD', { currency: 'KZT' }, 10_000), { wrapper: wrapperOf(s) });
    expect(result.current.rateStatus).toBe('missing');
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: null, rate: null });
    expect(result.current.resolve()).toMatchObject({ ok: false });

    act(() => result.current.setRateText('5,2'));
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 52_000, rate: 5.2 });
    const r = result.current.resolve();
    expect(r).toMatchObject({ ok: true, debtMinor: 10_000, walletMinor: 52_000 });
    if (r.ok) r.remember();
    expect(s.getRate('USD', 'KZT')).toMatchObject({ rate: 5.2, entered: true });
  });

  it('правка автоматического курса для одного платежа его не запоминает', async () => {
    const s = await service();
    const { result } = renderHook(() => useCrossFx('USD', { currency: 'TJS' }, 10_000), { wrapper: wrapperOf(s) });
    act(() => result.current.setRateText('11,5'));
    const r = result.current.resolve();
    expect(r).toMatchObject({ ok: true, walletMinor: 115_000 });
    if (r.ok) r.remember();
    expect(s.getRate('USD', 'TJS')).toMatchObject({ rate: 10.95, source: 'nbt' });
  });

  it('смена кошелька на другую валюту: курс берётся заново, сумма долга остаётся', async () => {
    const s = await service();
    let wallet = { currency: 'TJS' };
    const { result, rerender } = renderHook(() => useCrossFx('USD', wallet, 10_000), { wrapper: wrapperOf(s) });
    act(() => result.current.setRateText('11,5'));
    wallet = { currency: 'EUR' };
    rerender();
    expect(result.current.state.debtMinor).toBe(10_000);
    expect(result.current.state.rate).toBeCloseTo(10.95 / 12.78, 8);
    expect(result.current.rateStatus).toBe('ok');
  });

  it('текст курса, который не число, не меняет курс', async () => {
    const s = await service();
    const { result } = renderHook(() => useCrossFx('USD', { currency: 'TJS' }, 10_000), { wrapper: wrapperOf(s) });
    act(() => result.current.setRateText('abc'));
    expect(result.current.rateText).toBe('abc');
    expect(result.current.state.rate).toBeNull();
  });
});

describe('useCrossFx: сумма в валюте долга задаётся снаружи (controlled)', () => {
  it('списание следует за внешней суммой по курсу; правка курса и списания пользователем остаётся при смене суммы', async () => {
    const s = await service();
    let debt: number | null = 10_000;
    const { result, rerender } = renderHook(() => useCrossFx('USD', { currency: 'TJS' }, debt, { controlled: true }), { wrapper: wrapperOf(s) });
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 109_500, rate: 10.95 });
    debt = 20_000;
    rerender();
    expect(result.current.state).toEqual({ debtMinor: 20_000, walletMinor: 219_000, rate: 10.95 });
    act(() => result.current.setRateText('11'));
    expect(result.current.state).toEqual({ debtMinor: 20_000, walletMinor: 220_000, rate: 11 });
    debt = 10_000;
    rerender();
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 110_000, rate: 11 });
    act(() => result.current.edit({ field: 'wallet', minor: 120_000 }));
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 120_000, rate: 12 });
  });

  it('кошелька нет, сумма есть: когда кошелёк выбран, списание считается от неё', async () => {
    const s = await service();
    let wallet = undefined as { currency: string } | undefined;
    const { result, rerender } = renderHook(() => useCrossFx('USD', wallet, 10_000, { controlled: true }), { wrapper: wrapperOf(s) });
    expect(result.current.rateStatus).toBe('none');
    wallet = { currency: 'TJS' };
    rerender();
    expect(result.current.state).toEqual({ debtMinor: 10_000, walletMinor: 109_500, rate: 10.95 });
  });
});
