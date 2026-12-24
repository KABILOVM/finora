import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChartScrub, TOUCH_LINGER_MS } from './ChartScrub';
import { act, fire, render, screen, user } from './testUtils';

const YS = [0.8, 0.2, 0.5, 0.4, 0.6];

/** Обёртка с состоянием: выбранная точка видна текстом. parentDown — ловит ли нажатие внешний блок («долгое нажатие» на «Главной»). */
function Demo({ parentDown }: { parentDown?: () => void }) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <div onPointerDown={parentDown}>
      <p data-testid="active">{active === null ? 'нет' : active}</p>
      <ChartScrub ys={YS} label="Остаток" valueText={(i) => `точка ${i}`} active={active} onActive={setActive} />
    </div>
  );
}

const active = () => document.querySelector('[data-testid="active"]')?.textContent;
const chart = () => screen.getByRole('slider', { name: 'Остаток' });
/** Касание или мышь в точке x (график шириной 200: точки на 0, 50, 100, 150, 200). */
const point = (type: string, x: number, pointerType = 'touch') => {
  const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 });
  Object.defineProperty(e, 'pointerType', { value: pointerType });
  fire(chart(), e);
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 200, height: 60, right: 200, bottom: 60, x: 0, y: 0, toJSON: () => ({}) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ChartScrub: палец', () => {
  it('выбирает ближайшую точку и ведёт её за пальцем; за краем графика остаётся крайняя', () => {
    render(<Demo />);
    point('pointerdown', 60);
    expect(active()).toBe('1');
    point('pointermove', 140);
    expect(active()).toBe('3');
    point('pointermove', 900);
    expect(active()).toBe('4');
    point('pointermove', -50);
    expect(active()).toBe('0');
  });

  it('после отпускания значение задерживается, чтобы его успели прочесть, и сбрасывается', () => {
    vi.useFakeTimers();
    render(<Demo />);
    point('pointerdown', 60);
    point('pointerup', 60);
    expect(active()).toBe('1');
    act(() => void vi.advanceTimersByTime(TOUCH_LINGER_MS + 10));
    expect(active()).toBe('нет');
  });

  it('новое касание во время задержки не сбрасывается старым таймером', () => {
    vi.useFakeTimers();
    render(<Demo />);
    point('pointerdown', 60);
    point('pointerup', 60);
    act(() => void vi.advanceTimersByTime(TOUCH_LINGER_MS - 100));
    point('pointerdown', 140);
    act(() => void vi.advanceTimersByTime(TOUCH_LINGER_MS));
    expect(active()).toBe('3');
  });

  it('браузер забрал касание под прокрутку — выбор снимается сразу', () => {
    render(<Demo />);
    point('pointerdown', 60);
    point('pointercancel', 60);
    expect(active()).toBe('нет');
  });

  it('нажатие на график не доходит до внешнего блока: долгое нажатие там открыло бы меню', () => {
    const parentDown = vi.fn();
    render(<Demo parentDown={parentDown} />);
    point('pointerdown', 60);
    expect(parentDown).not.toHaveBeenCalled();
  });
});

describe('ChartScrub: мышь', () => {
  it('достаточно навести, нажимать не нужно; увели мышь — сброс', () => {
    render(<Demo />);
    point('pointermove', 140, 'mouse');
    expect(active()).toBe('3');
    // React строит onPointerLeave из pointerout
    const out = new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body });
    Object.defineProperty(out, 'pointerType', { value: 'mouse' });
    fire(chart(), out);
    expect(active()).toBe('нет');
  });
});

describe('ChartScrub: клавиатура и чтение с экрана', () => {
  it('стрелки идут от последней точки, Home и End — к краям, за край не выходят', async () => {
    render(<Demo />);
    act(() => chart().focus());
    expect(active()).toBe('нет');
    await user.keyboard('{ArrowLeft}');
    expect(active()).toBe('3');
    await user.keyboard('{Home}');
    expect(active()).toBe('0');
    await user.keyboard('{ArrowLeft}');
    expect(active()).toBe('0');
    await user.keyboard('{End}');
    expect(active()).toBe('4');
    await user.keyboard('{ArrowRight}');
    expect(active()).toBe('4');
  });

  it('Escape и уход фокуса сбрасывают выбор', async () => {
    render(<Demo />);
    act(() => chart().focus());
    await user.keyboard('{ArrowLeft}{Escape}');
    expect(active()).toBe('нет');
    await user.keyboard('{ArrowLeft}');
    act(() => chart().blur());
    expect(active()).toBe('нет');
  });

  it('значение объявляется словами; без выбора — последняя точка', async () => {
    render(<Demo />);
    expect(chart().getAttribute('aria-valuetext')).toBe('точка 4');
    act(() => chart().focus());
    await user.keyboard('{Home}');
    expect(chart().getAttribute('aria-valuetext')).toBe('точка 0');
    expect(chart().getAttribute('aria-valuenow')).toBe('0');
    expect(chart().getAttribute('aria-valuemax')).toBe('4');
  });

  it('метка стоит на самой точке графика', () => {
    render(<Demo />);
    expect(document.querySelector('[data-testid="scrub-dot"]')).toBeNull();
    point('pointerdown', 60);
    const dot = document.querySelector<HTMLElement>('[data-testid="scrub-dot"]');
    expect(dot?.style.left).toBe('25%');
    expect(dot?.style.top).toBe('20%');
  });
});
