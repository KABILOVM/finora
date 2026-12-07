import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { particleCount } from '../pile';
import { SEASON_PRESETS } from '../presets';
import { createSimSky, type Particles, type Renderer } from './sim';
import type { SkyCtx } from './types';

/** Ручные кадры: тест сам решает, когда «браузер» рисует следующий. */
let queue: ((t: number) => void)[] = [];
let now = 0;
const tick = (ms: number, frames = 1) => {
  for (let i = 0; i < frames; i++) {
    now += ms;
    const q = queue;
    queue = [];
    for (const cb of q) cb(now);
  }
};

interface Spy extends Renderer {
  draws: number;
  last: Particles | null;
  lastN: number;
  resized: number;
  size: [number, number, number] | null;
  themed: boolean[];
  destroyed: boolean;
}

const spyRenderer = (): Spy => {
  const r: Spy = {
    draws: 0,
    last: null,
    lastN: 0,
    resized: 0,
    size: null,
    themed: [],
    destroyed: false,
    kinds: () => [
      { weight: 6, boost: 1, turn: false },
      { weight: 1, boost: 2, turn: true },
    ],
    resize: (w, h, dpr) => {
      r.resized++;
      r.size = [w, h, dpr];
    },
    draw: (p, n) => {
      r.draws++;
      r.last = p;
      r.lastN = n;
    },
    theme: (d) => void r.themed.push(d),
    destroy: () => void (r.destroyed = true),
  };
  return r;
};

let host: HTMLElement;
beforeEach(() => {
  queue = [];
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => queue.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => (queue = []));
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  host.remove();
});

const ctx = (fps: 30 | 60 = 60): SkyCtx => ({ host, preset: SEASON_PRESETS.winter, season: 'winter', w: 390, h: 844, dpr: 1, dark: false, fps });
const landN = particleCount(SEASON_PRESETS.winter.count, 390, 844);

describe('«Живой» и «Кино»: физика каждый кадр', () => {
  it('снег падает: за секунду частицы в среднем опускаются', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    const before = Array.from(r.last!.y.slice(0, r.lastN));
    tick(16.7, 60);
    const after = Array.from(r.last!.y.slice(0, r.lastN));
    let down = 0;
    for (let i = 0; i < before.length; i++) if (after[i]! > before[i]!) down++;
    expect(down / before.length).toBeGreaterThan(0.7);
    sky.stop();
  });

  it('на блоки ложится столько же хлопьев, сколько в «Лёгком»; всего частиц больше', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    expect(sky.landers()).toHaveLength(landN);
    expect(r.lastN).toBeGreaterThanOrEqual(landN * 3);
    sky.stop();
  });

  it('30 кадров/с: рисует примерно через кадр браузера', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(30), () => r, 4);
    tick(16.7, 60);
    expect(r.draws).toBeGreaterThanOrEqual(27);
    expect(r.draws).toBeLessThanOrEqual(33);
    sky.stop();
  });

  it('прокрутка сдвигает снег вместе со страницей', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    const before = Array.from(r.last!.y.slice(0, r.lastN));
    sky.scroll(100);
    const after = Array.from(r.last!.y.slice(0, r.lastN));
    for (let i = 0; i < before.length; i++) expect(after[i]!).toBeLessThan(before[i]!);
    sky.stop();
  });

  it('новый размер экрана — холст и число частиц меняются, снег не «вываливается» волной', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    const n0 = r.lastN;
    sky.resize(1200, 900, 2);
    tick(16.7);
    expect(r.resized).toBeGreaterThanOrEqual(2);
    expect(r.lastN).toBeGreaterThan(n0);
    const ys = Array.from(r.last!.y.slice(0, r.lastN));
    // разбросаны по всей высоте, а не стоят все наверху
    expect(ys.filter((y) => y > 450).length).toBeGreaterThan(ys.length * 0.25);
    sky.stop();
  });

  it('смена темы доходит до рисования', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    sky.theme(true);
    expect(r.themed).toEqual([true]);
    sky.stop();
  });

  it('скрытая вкладка — кадры не запрашиваются; снова видна — снег идёт дальше', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7, 3);
    sky.pause();
    const d = r.draws;
    tick(16.7, 10);
    expect(r.draws).toBe(d);
    sky.resume();
    tick(16.7, 3);
    expect(r.draws).toBeGreaterThan(d);
    sky.stop();
  });

  it('рисовать нечем (нет контекста) — просит понизить режим', async () => {
    const sky = createSimSky(ctx(), () => null, 4);
    const demote = vi.fn();
    sky.onDemote = demote;
    await Promise.resolve();
    expect(demote).toHaveBeenCalledWith('lost');
    sky.stop();
  });

  it('устойчиво не успевает — просит понизить режим, один раз', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(30), () => r, 4);
    const demote = vi.fn();
    sky.onDemote = demote;
    tick(80, 80);
    expect(demote).toHaveBeenCalledTimes(1);
    expect(demote).toHaveBeenCalledWith('slow');
    sky.stop();
  });

  it('экран 75 Гц: 60 кадров/с так и рисуются, 30 — тоже, без округления вниз', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(60), () => r, 4);
    tick(1000 / 75, 75);
    expect(r.draws).toBeGreaterThanOrEqual(57);
    expect(r.draws).toBeLessThanOrEqual(62);
    sky.stop();
    const r30 = spyRenderer();
    const sky30 = createSimSky(ctx(30), () => r30, 4);
    tick(1000 / 75, 75);
    expect(r30.draws).toBeGreaterThanOrEqual(28);
    expect(r30.draws).toBeLessThanOrEqual(32);
    sky30.stop();
  });

  it('после «не успевает» потеря контекста всё равно доходит до движка', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(60), () => r, 4);
    const demote = vi.fn();
    sky.onDemote = demote;
    tick(80, 80); // ручной режим: «не успевает» движок пропустит мимо
    r.onLost?.();
    expect(demote).toHaveBeenNthCalledWith(1, 'slow');
    expect(demote).toHaveBeenNthCalledWith(2, 'lost');
    r.onLost?.();
    expect(demote).toHaveBeenCalledTimes(2);
    sky.stop();
  });

  it('адресная строка спряталась (высота чуть изменилась) — холст по новой высоте, снег не перезапускается', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    const before = r.last;
    sky.resize(390, 924, 1);
    tick(16.7);
    expect(r.size).toEqual([390, 924, 1]);
    expect(r.last).toBe(before);
    sky.stop();
  });

  it('движение пальца толкает воздух: хлопья рядом получают скорость по ходу движения', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    tick(16.7);
    const p = r.last!;
    const i = 0;
    p.x[i] = 200;
    p.y[i] = 400;
    const vx0 = p.vx[i]!;
    const move = (x: number) => document.dispatchEvent(Object.assign(new MouseEvent('pointermove', { clientX: x, clientY: 400 }), { pointerId: 1, pointerType: 'mouse' }));
    now += 10;
    move(150);
    now += 16;
    move(200);
    expect(p.vx[i]!).toBeGreaterThan(vx0 + 50);
    sky.stop();
  });

  it('остановка убирает холст и освобождает рисование', () => {
    const r = spyRenderer();
    const sky = createSimSky(ctx(), () => r, 4);
    expect(host.querySelector('canvas')).not.toBeNull();
    sky.stop();
    expect(host.querySelector('canvas')).toBeNull();
    expect(r.destroyed).toBe(true);
  });
});

describe('«Живой»: рисование на Canvas 2D', () => {
  it('без 2D-контекста (тестовая среда) просит понизить режим, холста не оставляет', async () => {
    const { createLiveSky } = await import('./canvas2d');
    const sky = createLiveSky(ctx());
    const demote = vi.fn();
    sky.onDemote = demote;
    await Promise.resolve();
    expect(demote).toHaveBeenCalledWith('lost');
    expect(host.querySelector('canvas')).toBeNull();
    sky.stop();
  });

  it('с контекстом рисует кадры и на смену темы перестраивает картинки', async () => {
    const { fakeCanvas } = await import('../testCanvas');
    fakeCanvas();
    const { createLiveSky } = await import('./canvas2d');
    const sky = createLiveSky(ctx());
    tick(16.7, 5);
    expect(sky.landers()).toHaveLength(landN);
    sky.theme(true);
    tick(16.7, 2);
    sky.stop();
    expect(host.querySelector('canvas')).toBeNull();
  });
});
