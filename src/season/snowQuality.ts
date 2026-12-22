import { useSyncExternalStore } from 'react';
import { subscribeTheme, THEME_EVENT } from '@/theme';
import type { SnowQuality } from './season';

// Отдельно от theme.ts: нужно только снегу и настройкам, а theme.ts целиком лежит в основном файле

/** Режим снега: 'lite' | 'live' | 'cinema'; ключа нет — «Авто» (по мощности устройства). Хранится на устройстве: мощность — свойство устройства. */
const SNOW_KEY = 'finora-snow';

export const SNOW_QUALITIES: readonly SnowQuality[] = ['auto', 'lite', 'live', 'cinema'];
export const DEFAULT_SNOW_QUALITY: SnowQuality = 'auto';
export const isSnowQuality = (v: string | null): v is SnowQuality => v !== null && (SNOW_QUALITIES as readonly string[]).includes(v);

/** Режим снега, выбранный человеком: «Авто», если ничего не выбрано или значение испорчено. */
export function readSnowQuality(): SnowQuality {
  try {
    const stored = localStorage.getItem(SNOW_KEY);
    if (isSnowQuality(stored)) return stored;
  } catch {
    /* хранилище недоступно — «Авто» */
  }
  return DEFAULT_SNOW_QUALITY;
}

export function saveSnowQuality(q: SnowQuality): void {
  try {
    if (q === DEFAULT_SNOW_QUALITY) localStorage.removeItem(SNOW_KEY);
    else localStorage.setItem(SNOW_KEY, q);
  } catch {
    /* не сохранилось — выбор всё равно применится до перезагрузки */
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Режим снега и функция для его смены; компоненты обновляются сами. */
export function useSnowQuality(): [SnowQuality, (q: SnowQuality) => void] {
  const q = useSyncExternalStore(subscribeTheme, readSnowQuality, () => DEFAULT_SNOW_QUALITY);
  return [q, saveSnowQuality];
}
