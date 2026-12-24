import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/cn';

/** Сколько держится значение после того, как палец убрали: короткое касание иначе мелькнуло бы и ничего не показало. */
export const TOUCH_LINGER_MS = 1200;

export interface ChartScrubProps {
  /** Высота каждой точки графика слева направо, в долях высоты: 0 — верх, 1 — низ. Точки стоят через равные промежутки. */
  ys: readonly number[];
  /** Что за график — подпись для программ чтения с экрана. */
  label: string;
  /** Точка словами: «вчера: 1 200 с.». */
  valueText: (index: number) => string;
  /** Выбранная точка; null — ничего не выбрано, экран показывает обычное (последнее) значение. */
  active: number | null;
  onActive: (index: number | null) => void;
  className?: string;
}

/**
 * Прозрачный слой поверх графика: ведёшь пальцем (или мышью) — выбирается ближайшая точка, на ней стоят черта и метка. Само значение
 * показывает экран, крупно и на привычном месте, а не под пальцем. Отпустили — выбор снимается. Цвет черты и метки — currentColor.
 *
 * Палец вниз или вверх — по-прежнему прокрутка (touch-action: pan-y), браузер тогда присылает pointercancel. Для клавиатуры это
 * ползунок: стрелки, Home, End, Escape. Кладётся в блок с position: relative того же размера, что и рисунок графика.
 */
export function ChartScrub({ ys, label, valueText, active, onActive, className }: ChartScrubProps) {
  const last = ys.length - 1;
  const pressed = useRef(false);
  const linger = useRef<ReturnType<typeof setTimeout>>();
  const report = useRef(onActive);
  report.current = onActive;

  // график убрали с экрана (спрятали суммы) — выбранного дня больше нет
  useEffect(
    () => () => {
      clearTimeout(linger.current);
      report.current(null);
    },
    [],
  );

  const select = (index: number | null) => {
    clearTimeout(linger.current);
    if (index !== active) onActive(index);
  };
  const pick = (e: PointerEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    if (width <= 0) return;
    select(Math.min(last, Math.max(0, Math.round(((e.clientX - left) / width) * last))));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const from = active ?? last;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') select(Math.max(0, from - 1));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') select(Math.min(last, from + 1));
    else if (e.key === 'Home') select(0);
    else if (e.key === 'End') select(last);
    else if (e.key === 'Escape' && active !== null) select(null);
    else return;
    e.preventDefault();
  };

  const y = active === null ? undefined : ys[active];
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={active ?? last}
      aria-valuetext={valueText(active ?? last)}
      onPointerDown={(e) => {
        e.stopPropagation(); // держать палец на графике — не «долгое нажатие» на блок «Главной»
        pressed.current = true;
        pick(e);
      }}
      onPointerMove={(e) => {
        if (pressed.current || e.pointerType === 'mouse') pick(e);
      }}
      onPointerUp={(e) => {
        pressed.current = false;
        if (e.pointerType === 'mouse') return;
        clearTimeout(linger.current);
        linger.current = setTimeout(() => report.current(null), TOUCH_LINGER_MS);
      }}
      onPointerCancel={() => {
        pressed.current = false;
        select(null);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        pressed.current = false;
        select(null);
      }}
      onKeyDown={onKeyDown}
      onBlur={() => select(null)}
      className={cn('absolute inset-0 cursor-crosshair touch-pan-y select-none rounded-xl [-webkit-touch-callout:none]', className)}
    >
      {active !== null && y !== undefined && (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-current opacity-60" style={{ left: `${(active / Math.max(1, last)) * 100}%` }} />
          <span
            aria-hidden="true"
            data-testid="scrub-dot"
            className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-current shadow-float"
            style={{ left: `${(active / Math.max(1, last)) * 100}%`, top: `${y * 100}%` }}
          />
        </>
      )}
    </div>
  );
}
