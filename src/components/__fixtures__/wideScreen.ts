import { act } from '@/components/testUtils';
import { vi } from 'vitest';

/**
 * Экран компьютера в тестах: отвечает «да» только на запрос ширины двух колонок (WIDE_QUERY в Columns.tsx).
 * Снимается вместе с остальными подменами: `vi.unstubAllGlobals()`.
 */
export function stubWideScreen(wide = true): { set: (wide: boolean) => void } {
  let now = wide;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return query === '(min-width: 1280px)' && now;
    },
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  }));
  return {
    set: (next) => {
      now = next;
      act(() => listeners.forEach((cb) => cb()));
    },
  };
}
