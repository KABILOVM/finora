import { useMemo, useState } from 'react';
import type { CurrencyCode, Minor, Wallet } from '@/domain/types';
import { formatRate, parseRateText } from '@/features/transactions/txForm';
import { useRateService, useRates } from '@/rates/hooks';
import { applyCrossFxEdit, initialCrossFx, type CrossFxCurrencies, type CrossFxEdit, type CrossFxState } from './crossFx';

/** Что известно о курсе «валюта долга → валюта кошелька»: none — валюты совпадают или кошелёк не выбран. */
export type CrossFxRateStatus = 'none' | 'ok' | 'stale' | 'missing' | 'entered';

export type CrossFxResolution =
  | { ok: true; debtMinor: Minor; walletMinor: Minor; remember: () => void }
  | { ok: false; error: string };

export interface CrossFx {
  state: CrossFxState;
  rateStatus: CrossFxRateStatus;
  /** Текст поля курса: как набрал человек, а пока не набирал — курс из состояния. */
  rateText: string;
  edit: (e: CrossFxEdit) => void;
  setRateText: (text: string) => void;
  /** Готовые суммы для сохранения или ошибка понятным текстом. remember() запоминает введённый руками курс (после успешного сохранения). */
  resolve: () => CrossFxResolution;
}

interface Store {
  /** Пара валют, для которой набрано состояние: сменили кошелёк на другую валюту — курс и списание считаются заново. */
  key: string;
  base: CrossFxState;
  /** service — курс берётся из сервиса курсов (списание следует за ним); user — курс задан человеком или выведен из его суммы списания. */
  owner: 'service' | 'user';
  typed: string | null;
}

export interface UseCrossFxOptions {
  /**
   * true — сумма в валюте долга живёт снаружи (главное поле экрана), третий аргумент — её ТЕКУЩЕЕ значение при каждом рендере, а
   * списание пересчитывается за ней по курсу. false (по умолчанию) — третий аргумент только начальное значение, сумму правит edit().
   */
  controlled?: boolean;
}

/**
 * Состояние трёх полей платежа с кошелька в другой валюте (см. crossFx.ts). Курс по умолчанию — из сервиса курсов; нет курса совсем —
 * человек вводит курс или сумму списания сам (ввод денег от сети не зависит). Курс, введённый там, где его нет, запоминается.
 */
export function useCrossFx(
  debtCurrency: CurrencyCode,
  wallet: Pick<Wallet, 'currency'> | undefined,
  initialDebtMinor: Minor | null = null,
  opts: UseCrossFxOptions = {},
): CrossFx {
  const controlled = opts.controlled === true;
  const { getRate } = useRates();
  const rateService = useRateService();
  const walletCurrency = wallet?.currency;
  const key = `${debtCurrency}>${walletCurrency ?? ''}`;
  const c = useMemo<CrossFxCurrencies | null>(() => (walletCurrency ? { debtCurrency, walletCurrency } : null), [debtCurrency, walletCurrency]);

  const lookup = useMemo(
    () => (walletCurrency !== undefined && walletCurrency !== debtCurrency ? getRate(debtCurrency, walletCurrency) : null),
    [getRate, debtCurrency, walletCurrency],
  );
  const serviceRate = lookup?.rate ?? null;

  const [store, setStore] = useState<Store>(() => ({ key, base: { debtMinor: initialDebtMinor, walletMinor: null, rate: null }, owner: 'service', typed: null }));
  const normalize = (s: Store): Store =>
    s.key === key ? s : { key, base: { debtMinor: s.base.debtMinor, walletMinor: null, rate: null }, owner: 'service', typed: null };
  const cur = normalize(store);
  const derive = (s: Store): CrossFxState => {
    if (c === null) return controlled ? { ...s.base, debtMinor: initialDebtMinor } : s.base;
    if (s.owner === 'service') return initialCrossFx(controlled ? initialDebtMinor : s.base.debtMinor, serviceRate, c);
    // курс или списание заданы человеком, а сумма долга снаружи изменилась: списание пересчитывается по заданному курсу
    return controlled && s.base.debtMinor !== initialDebtMinor ? applyCrossFxEdit(s.base, { field: 'debt', minor: initialDebtMinor }, c) : s.base;
  };
  const state = derive(cur);

  const apply = (e: CrossFxEdit, typed?: string | null) => {
    if (c === null) {
      // кошелька ещё нет: запоминаем только сумму долга, чтобы списание посчиталось, когда он появится
      if (e.field === 'debt' && !controlled) setStore((prev) => ({ ...normalize(prev), base: { ...normalize(prev).base, debtMinor: e.minor } }));
      return;
    }
    setStore((prev) => {
      const from = normalize(prev);
      const next = applyCrossFxEdit(derive(from), e, c);
      return {
        key,
        base: next,
        owner: e.field === 'debt' ? from.owner : 'user',
        typed: typed !== undefined ? typed : e.field === 'wallet' ? null : from.typed,
      };
    });
  };

  const rateStatus: CrossFxRateStatus =
    walletCurrency === undefined || walletCurrency === debtCurrency ? 'none' : lookup === null ? 'missing' : lookup.entered === true ? 'entered' : lookup.stale ? 'stale' : 'ok';

  const resolve = (): CrossFxResolution => {
    const { debtMinor, walletMinor, rate } = state;
    if (debtMinor === null || debtMinor <= 0) return { ok: false, error: 'Укажите сумму в валюте долга' };
    if (walletMinor === null || walletMinor <= 0) {
      return { ok: false, error: rate === null ? 'Курса пока нет — введите курс или сумму списания' : 'Сумма списания должна быть больше нуля' };
    }
    const remember = () => {
      // запоминаем только курс, которого у сервиса не было (или который уже был введён руками), — не подмену автоматического курса
      if (c === null || rate === null || cur.owner !== 'user' || !(lookup === null || lookup.entered === true)) return;
      try {
        rateService.rememberEnteredRate(c.debtCurrency, c.walletCurrency, rate);
      } catch (err) {
        console.error('Введённый курс не запомнен (платёж сохранён):', err);
      }
    };
    return { ok: true, debtMinor, walletMinor, remember };
  };

  return {
    state,
    rateStatus,
    rateText: cur.typed ?? (state.rate !== null ? formatRate(state.rate) : ''),
    edit: (e) => apply(e),
    setRateText: (text) => apply({ field: 'rate', rate: parseRateText(text) }, text),
    resolve,
  };
}
