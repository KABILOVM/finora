import { useSyncExternalStore } from 'react';
import { useFxPref, useScene, useSeasonPref } from '@/theme';
import { activeSeason, isFestive, weatherEffect, type SeasonKind } from './season';
import { useWeatherCode } from './useWeatherCode';

const QUERY = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (cb: () => void): (() => void) => {
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null;
  mq?.addEventListener?.('change', cb);
  return () => mq?.removeEventListener?.('change', cb);
};
const readMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;

/** У устройства включено «уменьшить движение»; компонент обновляется сам, когда настройку меняют. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeMotion, readMotion, () => false);
}

/** Настройки человека и устройства, от которых зависит и сезон, и новогоднее убранство. */
const useInputs = () => ({ pref: useSeasonPref()[0], fx: useFxPref()[0], reduced: useReducedMotion(), now: new Date() });

/**
 * Эффект (сезон или погода), который сейчас нужно показать; null — никакого (правила — в activeSeason). Одно значение для слоя сезона и для
 * живого фона образа: когда сезон показан, частицы образа не рисуются — летает что-то одно.
 */
export function useActiveSeason(): SeasonKind | null {
  const inputs = useInputs();
  const scene = useScene();
  const code = useWeatherCode();
  // погода ещё читается: в «Авто» пока ничего не показываем, чтобы осень не мигнула перед дождём
  if (inputs.pref === 'auto' && code === undefined) return null;
  return activeSeason({ ...inputs, scene, weather: weatherEffect(code ?? null) });
}

/** Новогоднее время: гирлянда, еловые ветки и кнопка «Запустить салют» (правила — в isFestive). */
export const useFestive = (): boolean => isFestive(useInputs());
