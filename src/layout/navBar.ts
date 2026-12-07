import { useMemo, useSyncExternalStore } from 'react';
import { DEFAULT_BAR, SECTIONS } from '@/app/sections';

/*
 * Свои кнопки нижней панели телефона: три раздела между которыми стоит «+», «Ещё» всегда последний. Выбор хранится на этом
 * устройстве (панель есть только у телефона); меняется в «Настройках» → «Нижнее меню».
 */

const KEY = 'finora-nav-bar';
const EVENT = 'finora-nav-bar-change';
/** Сколько кнопок выбирает человек (четвёртая — «Ещё»). */
export const BAR_SIZE = 3;

/** Записанный выбор (id через запятую) → кнопки; испорченная или неполная запись — как было. */
export function parseBar(raw: string | null): readonly string[] {
  if (!raw) return DEFAULT_BAR;
  const ids = raw.split(',');
  const known = ids.every((id) => SECTIONS.some((s) => s.id === id));
  return ids.length === BAR_SIZE && known && new Set(ids).size === BAR_SIZE ? ids : DEFAULT_BAR;
}

const readRaw = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // хранилище недоступно — как было
  }
};

export const readBar = (): readonly string[] => parseBar(readRaw());

export function saveBar(bar: readonly string[]): void {
  const ids = parseBar(bar.join(','));
  try {
    if (ids.join(',') === DEFAULT_BAR.join(',')) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, ids.join(','));
  } catch {
    /* не сохранилось — выбор действует до перезагрузки */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Поставить раздел `id` на место кнопки `slot`; если он уже стоит на другой кнопке, они меняются местами. */
export function placeInBar(bar: readonly string[], slot: number, id: string): string[] {
  const next = [...bar];
  const was = next.indexOf(id);
  if (was === slot) return next;
  if (was >= 0) next[was] = next[slot]!;
  next[slot] = id;
  return next;
}

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
};

/** Кнопки нижней панели; компонент обновляется сам, когда их меняют (и в другой вкладке). */
export function useNavBar(): [readonly string[], (bar: readonly string[]) => void] {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const bar = useMemo(() => parseBar(raw), [raw]);
  return [bar, saveBar];
}
