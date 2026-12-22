import { useSyncExternalStore } from 'react';
import type { SnowTier } from './season';

// Отдельно от theme.ts: нужно только движку снега и настройкам, а theme.ts целиком лежит в основном файле

/** Событие «режим идущего снега сменился» (его шлёт engine.ts). Отдельное от события темы: на то движок снега перерисовывает картинки. */
export const SNOW_TIER_EVENT = 'finora-snow-tier';

/** В каком режиме снег идёт прямо сейчас (атрибут data-snow-tier на <html> ставит движок); null — снега нет. */
function readSnowTierNow(): SnowTier | null {
  const v = document.documentElement.getAttribute('data-snow-tier');
  return v === 'lite' || v === 'live' || v === 'cinema' ? v : null;
}

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener(SNOW_TIER_EVENT, cb);
  return () => window.removeEventListener(SNOW_TIER_EVENT, cb);
};

/** То же для компонента: обновляется сам. */
export function useSnowTierNow(): SnowTier | null {
  return useSyncExternalStore(subscribe, readSnowTierNow, () => null);
}
