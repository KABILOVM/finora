import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@/components/testUtils';
import { daysToNewYear, endSalute, greetedYear, launchSalute, msToNewYear, saluteDue, useSalute, watchMidnight, type Salute } from './salute';

/** Что сейчас с салютом — глазами компонента. */
const result: { current: Salute | null } = { current: null };
function Probe() {
  result.current = useSalute();
  return null;
}

const at = (s: string) => new Date(s);

describe('когда салют', () => {
  it('сам — только 1 января и один раз в году', () => {
    expect(saluteDue(at('2027-01-01T00:00:00'), null)).toBe(true);
    expect(saluteDue(at('2027-01-01T20:00:00'), '2026')).toBe(true);
    expect(saluteDue(at('2027-01-01T20:00:00'), '2027')).toBe(false);
    expect(saluteDue(at('2026-12-31T23:59:59'), null)).toBe(false);
    expect(saluteDue(at('2027-01-02T00:00:00'), null)).toBe(false);
  });

  it('какой год встречаем и сколько до него', () => {
    expect(greetedYear(at('2026-12-22T12:00:00'))).toBe(2027);
    expect(greetedYear(at('2027-01-05T12:00:00'))).toBe(2027);
    expect(daysToNewYear(at('2026-12-22T23:00:00'))).toBe(10);
    expect(daysToNewYear(at('2026-12-31T23:59:00'))).toBe(1);
    expect(daysToNewYear(at('2027-01-01T00:00:00'))).toBe(0);
    expect(msToNewYear(at('2026-12-31T23:59:00'))).toBe(60_000);
  });
});

describe('запуск', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  it('приложение открыто в полночь — салют начинается сам; повторно в этот день — нет', () => {
    vi.setSystemTime(at('2026-12-31T23:59:58'));
    render(<Probe />);
    const stop = watchMidnight();
    expect(result.current).toBeNull();
    act(() => void vi.advanceTimersByTime(3000));
    expect(result.current?.by).toBe('clock');
    act(() => endSalute(result.current!.id));
    stop();
    const again = watchMidnight();
    expect(result.current).toBeNull();
    again();
  });

  it('кнопкой — в любой день и сколько угодно раз; часы свой салют не перебивают', () => {
    render(<Probe />);
    act(() => launchSalute());
    const first = result.current!;
    expect(first.by).toBe('hand');
    act(() => launchSalute('clock'));
    expect(result.current).toBe(first);
    act(() => endSalute(first.id));
    act(() => launchSalute());
    expect(result.current!.id).not.toBe(first.id);
    act(() => endSalute(result.current!.id));
  });
});
