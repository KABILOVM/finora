import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MoneyText } from '@/components/MoneyText';
import { formatMinor } from '@/domain/money';
import type { CurrencyCode } from '@/domain/types';
import { monthTitle } from '@/lib/dates';
import { monthShort, type MonthPoint } from '../analytics';

/** Столбцов на виду и место выбранного среди них (с нуля): слева четыре месяца раньше, справа один позже — соседи видны с обеих сторон. */
const VISIBLE = 6;
const MARK = 4;

const COL_W = 50;
const PLOT_H = 110;
const PLOT_TOP = 6;
const PLOT_BOTTOM = 106;
const BAR_W = 15;

/** Лента стоит столько миллисекунд — значит, остановилась (событие scrollend есть не во всех браузерах). */
export const SETTLE_MS = 140;

export interface MonthlyBarsProps {
  /** Месяцы по порядку, старые первыми (`monthStrip`). */
  points: readonly MonthPoint[];
  base: CurrencyCode;
  /** Выбранный месяц 'ГГГГ-ММ'. */
  selected: string;
  /** Лента остановилась на другом месяце или на него нажали: показать его на всём экране (то же, что стрелки наверху). */
  onSelect: (month: string) => void;
}

/** Ширина `columns` столбцов в долях видимой части ленты. */
const percent = (columns: number) => `${(columns / VISIBLE) * 100}%`;

const calmMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Доходы и расходы по месяцам — лента, которую листают пальцем: подсвеченное место стоит, месяцы едут под ним (у каждого доход — зелёный
 * столбик, расход — красный). Числа под графиком меняются сразу, пока лента едет; весь экран переключается, когда она остановилась.
 * Ещё можно нажать на месяц или, с клавиатуры, стрелками, Home и End. Рисунок — для глаз (role="img"), те же числа лежат таблицей
 * для скринридера.
 */
export function MonthlyBars({ points, base, selected, onSelect }: MonthlyBarsProps) {
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  /** Месяц под подсветкой, пока лента едет под пальцем; null — стоит на выбранном. */
  const [live, setLive] = useState<string | null>(null);
  const shown = live ?? selected;

  const n = points.length;
  const indexOf = (month: string) => points.findIndex((p) => p.month === month);
  const selectedIndex = indexOf(selected);
  const shownIndex = indexOf(shown);
  const current = points[shownIndex];
  const first = points[0]?.month;

  /** Куда лента едет сама (нажатие, стрелка); null — её двигает палец. */
  const target = useRef<number | null>(null);
  const touching = useRef(false);
  const colWidth = useRef(0);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>();
  const placedFor = useRef<string | undefined>(undefined);
  /** Где на экране стоял график, когда с него переключили месяц. */
  const keepTop = useRef<number | null>(null);

  const measure = () => (strip.current?.clientWidth ?? 0) / VISIBLE;
  /** Поставить ленту на месяц без движения: первый показ, поворот экрана, новые месяцы в начале. */
  const place = (index: number) => {
    if (strip.current && index >= 0) strip.current.scrollLeft = index * colWidth.current;
  };

  // блоки выше у каждого месяца разной высоты («Темп трат» есть только у идущего): возвращаем график на то место экрана, где он был
  // под пальцем. Свою привязку прокрутки браузер на этом экране не включает (overflow-anchor в AnalyticsPage): в Safari её нет вовсе
  useLayoutEffect(() => {
    const was = keepTop.current;
    keepTop.current = null;
    if (was === null || !root.current) return;
    const shift = root.current.getBoundingClientRect().top - was;
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
  }, [selected]);

  useLayoutEffect(() => {
    setLive(null);
    const el = strip.current;
    const w = measure();
    if (!el || w === 0 || selectedIndex < 0) return;
    const still = placedFor.current === first && colWidth.current === w;
    placedFor.current = first;
    colWidth.current = w;
    if (!still) {
      place(selectedIndex);
      return;
    }
    const left = selectedIndex * w;
    if (Math.abs(el.scrollLeft - left) <= 1) return;
    target.current = selectedIndex;
    if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior: calmMotion() ? 'auto' : 'smooth' });
    else el.scrollLeft = left;
  }, [selectedIndex, first]);

  const select = (month: string) => {
    keepTop.current = root.current?.getBoundingClientRect().top ?? null;
    onSelect(month);
  };
  /** Последние значения для обработчиков, которые срабатывают позже (таймер, размер). */
  const latest = useRef({ points, selected, selectedIndex, select });
  useLayoutEffect(() => {
    latest.current = { points, selected, selectedIndex, select };
  });

  useEffect(() => {
    const el = strip.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(() => {
      const w = measure();
      if (w === 0 || w === colWidth.current) return;
      colWidth.current = w;
      place(latest.current.selectedIndex);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const indexUnderMark = () => Math.max(0, Math.min(latest.current.points.length - 1, Math.round((strip.current?.scrollLeft ?? 0) / colWidth.current)));

  const settle = () => {
    if (touching.current) return;
    if (target.current !== null) {
      // ехала сама и встала: если не доехала (вкладку свернули) — ставим на место
      place(target.current);
      target.current = null;
      return;
    }
    const month = latest.current.points[indexUnderMark()]?.month;
    if (month !== undefined && month !== latest.current.selected) latest.current.select(month);
  };
  const settleSoon = () => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, SETTLE_MS);
  };

  const onScroll = () => {
    const w = measure();
    if (w === 0) return;
    if (w !== colWidth.current) {
      // ширина сменилась раньше, чем сработал ResizeObserver: старый отступ указывал бы на чужой месяц
      colWidth.current = w;
      place(selectedIndex);
      return;
    }
    if (target.current === null) setLive(points[indexUnderMark()]?.month ?? null);
    settleSoon();
  };
  const grab = () => {
    target.current = null;
  };

  const choose = (index: number) => {
    const month = points[index]?.month;
    if (month === undefined || month === selected) return false;
    select(month);
    return true;
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: shownIndex - 1, ArrowRight: shownIndex + 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (choose(to)) strip.current?.querySelector<HTMLElement>(`[data-month="${points[to]?.month}"]`)?.focus({ preventScroll: true });
  };

  // высота — по месяцам, которые сейчас на виду: одна давняя крупная покупка не прижмёт к полу все остальные
  const inView = points.slice(Math.max(0, shownIndex - MARK), shownIndex - MARK + VISIBLE);
  const scale = Math.max(1, ...inView.flatMap((p) => [p.incomeMinor, p.expenseMinor]));
  const height = (v: number) => (v <= 0 ? 0 : Math.min(PLOT_BOTTOM, Math.max(2, (v / scale) * (PLOT_BOTTOM - PLOT_TOP))));
  /** С какого месяца начинается волна появления столбиков: дальше не меняется, иначе она повторялась бы при листании. */
  const [riseFrom] = useState(() => Math.max(0, selectedIndex - MARK));

  return (
    // -mx-2: при 320 px в карточке остаётся 256 px, на шесть месяцев по 42,7 — меньше 44; расширяем ленту на поля карточки
    <div ref={root} className="-mx-2">
      <div className="relative">
        <div aria-hidden="true" className="absolute inset-y-0 rounded-control bg-surface-2" style={{ left: percent(MARK), width: percent(1) }} />
        <div
          ref={strip}
          data-testid="monthly-strip"
          className="month-strip scroll-x-quiet relative snap-x snap-mandatory overscroll-x-contain"
          // край тает там, где есть что листать дальше
          style={{ scrollPaddingLeft: percent(MARK), '--fade-l': shownIndex > MARK ? '1.5rem' : '0px', '--fade-r': n - shownIndex > VISIBLE - MARK ? '1.5rem' : '0px' } as React.CSSProperties}
          onScroll={onScroll}
          onWheel={grab}
          onTouchStart={() => {
            touching.current = true;
            grab();
          }}
          onTouchEnd={() => {
            touching.current = false;
            settleSoon();
          }}
          onTouchCancel={() => {
            touching.current = false;
            settleSoon();
          }}
        >
          {/* пустые столбцы по краям: чтобы под подсветку дошли и первый месяц, и последний */}
          <div style={{ width: percent(n + VISIBLE - 1), paddingLeft: percent(MARK), paddingRight: percent(VISIBLE - MARK - 1) }}>
            <div className="relative">
              <svg viewBox={`0 0 ${COL_W * n} ${PLOT_H}`} role="img" aria-label="Доходы и расходы по месяцам" className="block h-auto w-full overflow-visible" data-testid="monthly-bars">
                <line x1={-COL_W * MARK} x2={COL_W * (n + VISIBLE - MARK - 1)} y1={PLOT_BOTTOM} y2={PLOT_BOTTOM} className="stroke-border" strokeWidth="1" />
                {points.map((p, i) => {
                  const cx = COL_W * i + COL_W / 2;
                  const hi = height(p.incomeMinor);
                  const he = height(p.expenseMinor);
                  return (
                    <g key={p.month} opacity={i === shownIndex ? 1 : 0.55} style={{ '--i': Math.max(0, Math.min(VISIBLE, i - riseFrom)) } as React.CSSProperties}>
                      <rect data-testid={`bar-income-${p.month}`} x={cx - BAR_W - 1} y={PLOT_BOTTOM - hi} width={BAR_W} height={hi} rx="3" className="chart-bar fill-income" />
                      <rect data-testid={`bar-expense-${p.month}`} x={cx + 1} y={PLOT_BOTTOM - he} width={BAR_W} height={he} rx="3" className="chart-bar fill-expense" />
                    </g>
                  );
                })}
              </svg>
              <div className="h-11" />
              <div className="absolute inset-0 flex" role="group" aria-label="Месяцы" onKeyDown={onKeyDown}>
                {points.map((p, i) => (
                  <button
                    key={p.month}
                    type="button"
                    data-month={p.month}
                    aria-pressed={i === shownIndex}
                    aria-label={monthTitle(p.month)}
                    tabIndex={i === (shownIndex < 0 ? n - 1 : shownIndex) ? 0 : -1}
                    onClick={() => choose(i)}
                    className={`flex min-w-0 flex-1 snap-start items-end justify-center rounded-control pb-3.5 text-xs transition-colors ${i === shownIndex ? 'font-semibold text-text' : 'text-muted'}`}
                  >
                    {monthShort(p.month)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      {current && (
        <p className="mt-2 px-2 text-sm text-muted" data-testid="monthly-selected">
          {monthTitle(current.month)}: доходы <MoneyText minor={current.incomeMinor} currency={base} tone="income" /> · расходы{' '}
          <MoneyText minor={current.expenseMinor} currency={base} tone="expense" /> · разница{' '}
          <MoneyText minor={current.netMinor} currency={base} tone="auto" sign="always" />
        </p>
      )}
      <div className="mt-1 flex items-center justify-center gap-4 text-xs text-muted" aria-hidden="true">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-income" /> Доходы
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-expense" /> Расходы
        </span>
      </div>
      {/* sr-only на обёртке: высоту самой таблицы «1px» не ограничивает, и внизу страницы оставалась пустота */}
      <div className="sr-only">
        <table>
          <caption>Доходы и расходы по месяцам</caption>
          <thead>
            <tr>
              <th scope="col">Месяц</th>
              <th scope="col">Доходы</th>
              <th scope="col">Расходы</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.month}>
                <th scope="row">{p.month}</th>
                <td>{formatMinor(p.incomeMinor, base)}</td>
                <td>{formatMinor(p.expenseMinor, base)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
