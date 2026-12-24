import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fire, render, screen, user } from '@/components/testUtils';
import { formatMinor } from '@/domain/money';
import { shiftMonth } from '@/features/transactions/txFilters';
import type { MonthPoint } from '../analytics';
import { MonthlyBars, SETTLE_MS } from './MonthlyBars';

/** Двенадцать месяцев: ноябрь 2025 … октябрь 2026; доход растёт на 100, расход — на 10. */
const POINTS: MonthPoint[] = Array.from({ length: 12 }, (_, i) => {
  const incomeMinor = (i + 1) * 10_000;
  const expenseMinor = (i + 1) * 1_000;
  return { month: shiftMonth('2025-11', i), incomeMinor, expenseMinor, netMinor: incomeMinor - expenseMinor };
});

/** Лента шириной 300: шесть столбцов по 50, выбранный — пятый слева, поэтому месяц № i выбран при прокрутке i × 50. */
let width = 300;
const COL = 50;
const smooth = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  width = 300;
  smooth.mockClear();
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => width });
  // jsdom не умеет scrollTo: запоминаем, куда просили прокрутить (сама прокрутка в браузере идёт плавно, по кадрам)
  Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, value: smooth });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  Reflect.deleteProperty(Element.prototype, 'scrollTo');
  vi.useRealTimers();
});

const picked = vi.fn();
function Demo({ start = '2026-10', points = POINTS }: { start?: string; points?: readonly MonthPoint[] }) {
  const [month, setMonth] = useState(start);
  return (
    <>
      <button type="button" onClick={() => setMonth('2026-02')}>
        Стрелкой на февраль
      </button>
      <MonthlyBars
        points={points}
        base="TJS"
        selected={month}
        onSelect={(m) => {
          picked(m);
          setMonth(m);
        }}
      />
    </>
  );
}
beforeEach(() => picked.mockClear());

const strip = () => document.querySelector<HTMLElement>('[data-testid="monthly-strip"]')!;
const line = () => (document.querySelector('[data-testid="monthly-selected"]')?.textContent ?? '').replace(/\s+/g, ' ');
const money = (minor: number) => formatMinor(minor, 'TJS').replace(/\s+/g, ' ');
const heightOf = (id: string) => Number(document.querySelector(`[data-testid="${id}"]`)?.getAttribute('height'));
const scrollTo = (left: number) => {
  strip().scrollLeft = left;
  fire(strip(), new Event('scroll'));
};
const settle = () => act(() => void vi.advanceTimersByTime(SETTLE_MS + 10));
const month = (name: string) => screen.getByRole('button', { name });

describe('MonthlyBars: лента месяцев', () => {
  it('открывается на выбранном месяце, и соседние месяцы с обеих сторон остаются в ленте', () => {
    render(<Demo start="2026-03" />);
    expect(strip().scrollLeft).toBe(4 * COL);
    expect(month('Март 2026').getAttribute('aria-pressed')).toBe('true');
    expect(month('Февраль 2026')).toBeTruthy();
    expect(month('Апрель 2026')).toBeTruthy();
    expect(line()).toContain('Март 2026: доходы');
  });

  it('пока лента едет под пальцем, числа меняются сразу, а экран переключается, когда она остановилась', () => {
    render(<Demo />);
    scrollTo(10 * COL + 4);
    expect(line()).toContain('Сентябрь 2026: доходы');
    expect(line()).toContain(money(110_000));
    scrollTo(8 * COL - 6);
    expect(line()).toContain('Июль 2026: доходы');
    expect(picked).not.toHaveBeenCalled();
    settle();
    expect(picked.mock.calls).toEqual([['2026-07']]);
    expect(month('Июль 2026').getAttribute('aria-pressed')).toBe('true');
  });

  it('палец ещё на ленте — экран не переключается, пока не отпустили', () => {
    render(<Demo />);
    fire(strip(), new Event('touchstart', { bubbles: true }));
    scrollTo(9 * COL);
    settle();
    expect(line()).toContain('Август 2026');
    expect(picked).not.toHaveBeenCalled();
    fire(strip(), new Event('touchend', { bubbles: true }));
    settle();
    expect(picked.mock.calls).toEqual([['2026-08']]);
  });

  it('вернули ленту на тот же месяц — ничего не переключается', () => {
    render(<Demo />);
    scrollTo(10 * COL);
    scrollTo(11 * COL);
    settle();
    expect(picked).not.toHaveBeenCalled();
    expect(line()).toContain('Октябрь 2026');
  });

  it('нажатие на месяц: числа сразу его, лента подъезжает, а месяцы по дороге не мелькают', async () => {
    render(<Demo />);
    await user.click(month('Июнь 2026'));
    expect(picked.mock.calls).toEqual([['2026-06']]);
    expect(line()).toContain('Июнь 2026');
    expect(smooth).toHaveBeenCalledWith({ left: 7 * COL, behavior: 'smooth' });
    scrollTo(9 * COL); // кадр посередине пути
    expect(line()).toContain('Июнь 2026');
    scrollTo(7 * COL);
    settle();
    expect(picked).toHaveBeenCalledTimes(1);
    // доехала — дальше лента снова слушается пальца
    scrollTo(6 * COL);
    expect(line()).toContain('Май 2026');
  });

  it('месяц сменили стрелкой над экраном — лента едет к нему', async () => {
    render(<Demo />);
    await user.click(month('Стрелкой на февраль'));
    expect(smooth).toHaveBeenCalledWith({ left: 3 * COL, behavior: 'smooth' });
    expect(line()).toContain('Февраль 2026');
    expect(picked).not.toHaveBeenCalled();
  });

  it('палец перехватил едущую ленту — выбирается месяц, на котором остановились', async () => {
    render(<Demo />);
    await user.click(month('Июнь 2026'));
    fire(strip(), new Event('touchstart', { bubbles: true }));
    scrollTo(9 * COL);
    fire(strip(), new Event('touchend', { bubbles: true }));
    settle();
    expect(picked.mock.calls).toEqual([['2026-06'], ['2026-08']]);
  });

  it('экран повернули: ширина другая — месяц остаётся тем же', () => {
    render(<Demo start="2026-06" />);
    expect(strip().scrollLeft).toBe(7 * COL);
    width = 600;
    scrollTo(7 * COL); // браузер прислал прокрутку со старым отступом
    expect(strip().scrollLeft).toBe(7 * 100);
    settle();
    expect(picked).not.toHaveBeenCalled();
    expect(line()).toContain('Июнь 2026');
  });

  it('просят меньше движения — лента встаёт на месяц без плавной прокрутки', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    render(<Demo />);
    await user.click(month('Июнь 2026'));
    expect(smooth).toHaveBeenCalledWith({ left: 7 * COL, behavior: 'auto' });
    vi.unstubAllGlobals();
  });
});

describe('MonthlyBars: клавиатура', () => {
  it('Tab останавливается на ленте один раз — на выбранном месяце; стрелки, Home и End переключают', async () => {
    render(<Demo />);
    const stops = screen.getAllByRole('button').filter((b) => b.tabIndex === 0 && b.closest('[data-testid="monthly-strip"]'));
    expect(stops).toHaveLength(1);
    act(() => month('Октябрь 2026').focus());
    await user.keyboard('{ArrowLeft}');
    expect(picked).toHaveBeenLastCalledWith('2026-09');
    expect(document.activeElement).toBe(month('Сентябрь 2026'));
    await user.keyboard('{ArrowRight}');
    expect(picked).toHaveBeenLastCalledWith('2026-10');
    picked.mockClear();
    await user.keyboard('{ArrowRight}');
    expect(picked).not.toHaveBeenCalled(); // дальше текущего месяца нет
    await user.keyboard('{Home}');
    expect(picked).toHaveBeenLastCalledWith('2025-11');
    await user.keyboard('{End}');
    expect(picked).toHaveBeenLastCalledWith('2026-10');
  });
});

describe('MonthlyBars: высота столбиков', () => {
  it('считается по месяцам, которые видны: давняя крупная покупка не прижимает остальные к полу', () => {
    const points = POINTS.map((p, i) => (i === 0 ? { ...p, expenseMinor: 100_000_000 } : p));
    render(<Demo points={points} />);
    expect(heightOf('bar-income-2026-10')).toBeGreaterThan(90);
    // долистали до той покупки — теперь самый высокий столбик у неё
    scrollTo(2 * COL);
    expect(heightOf('bar-expense-2025-11')).toBeGreaterThan(90);
    expect(heightOf('bar-income-2026-01')).toBeLessThan(5);
  });
});
