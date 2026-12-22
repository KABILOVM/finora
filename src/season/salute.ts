import { useSyncExternalStore } from 'react';

/**
 * Салют: кто и когда его запускает. Само небо — src/season/festive/Fireworks.tsx (ленивый файл). Запустить его можно кнопкой в любой
 * момент новогоднего времени; сам он начинается ровно в полночь 1 января, а если приложение открыли позже — один раз при первом
 * входе в этот день.
 */

/** by: человек нажал кнопку (небо во весь экран, нажатия пускают залпы) или начался сам (поверх страницы, ничему не мешает). */
export type Salute = { by: 'hand' | 'clock'; id: number };

/** Год, салют которого на этом устройстве уже показан сам. */
const KEY = 'finora-salute';
let current: Salute | null = null;
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function launchSalute(by: Salute['by'] = 'hand'): void {
  // свой салют уже идёт — часы его не перебивают
  if (by === 'clock' && current) return;
  current = { by, id: nextId++ };
  emit();
}

export function endSalute(id: number): void {
  if (current?.id !== id) return;
  current = null;
  emit();
}

export const useSalute = (): Salute | null =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
    () => current,
    () => null,
  );

/** Пора ли салюту начаться самому: идёт 1 января, а в этом году его здесь ещё не было. */
export const saluteDue = (now: Date, shown: string | null): boolean => now.getMonth() === 0 && now.getDate() === 1 && shown !== String(now.getFullYear());

/** Сколько мс до ближайшей полуночи 1 января по часам устройства. */
export const msToNewYear = (now: Date): number => new Date(now.getFullYear() + 1, 0, 1).getTime() - now.getTime();

/** Какой год встречаем: в декабре — следующий, с 1 января — нынешний. */
export const greetedYear = (now: Date): number => now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0);

/** Сколько полных или неполных дней до 1 января; с 1 января — 0. */
export const daysToNewYear = (now: Date): number =>
  now.getMonth() < 6 ? 0 : Math.round((Date.UTC(now.getFullYear() + 1, 0, 1) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);

/** Запускает салют, если пора, и запоминает это. */
function startIfDue(): void {
  const now = new Date();
  let shown: string | null = null;
  try {
    shown = localStorage.getItem(KEY);
  } catch {
    /* хранилище недоступно: салют покажется ещё раз — не беда */
  }
  if (document.hidden || !saluteDue(now, shown)) return;
  try {
    localStorage.setItem(KEY, String(now.getFullYear()));
  } catch {
    /* см. выше */
  }
  launchSalute('clock');
}

/** Ждёт полночь (и возвращение на вкладку: таймер спящего телефона опаздывает). Возвращает остановку. */
export function watchMidnight(): () => void {
  startIfDue();
  const wait = msToNewYear(new Date());
  // больше 24 дней setTimeout не умеет; новогоднее время начинается позже, но «Новый год» можно выбрать и летом
  const timer = wait < 2 ** 31 - 1 ? window.setTimeout(startIfDue, wait + 50) : 0;
  document.addEventListener('visibilitychange', startIfDue);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', startIfDue);
  };
}
