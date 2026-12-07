import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { particleCount } from '../pile';
import { SEASON_PRESETS } from '../presets';
import type { SkyCtx } from './types';
import { createCinemaSky, webglRenderer } from './webgl';

let queue: ((t: number) => void)[] = [];
let now = 1000;
const tick = (ms: number, frames = 1) => {
  for (let i = 0; i < frames; i++) {
    now += ms;
    const q = queue;
    queue = [];
    for (const cb of q) cb(now);
  }
};

/** Поддельный WebGL: принимает любые вызовы, шейдеры и программа «собираются». */
function fakeGl() {
  const calls: Record<string, unknown[][]> = {};
  const gl = new Proxy({} as Record<string, unknown>, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (/^[A-Z_0-9]+$/.test(key)) return key;
      return (...args: unknown[]) => {
        (calls[key] ??= []).push(args);
        if (key === 'getShaderParameter' || key === 'getProgramParameter') return true;
        if (key === 'getExtension') return null;
        if (key === 'getAttribLocation') return 0;
        return {};
      };
    },
  });
  return { gl, calls };
}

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

const ctx = (): SkyCtx => ({ host, preset: SEASON_PRESETS.winter, season: 'winter', w: 390, h: 844, dpr: 2, dark: true, fps: 60 });

describe('«Кино» на WebGL', () => {
  it('без WebGL рисования нет, и небо просит понизить режим', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    expect(webglRenderer(document.createElement('canvas'), ctx())).toBeNull();
    const sky = createCinemaSky(ctx());
    const demote = vi.fn();
    sky.onDemote = demote;
    await Promise.resolve();
    expect(demote).toHaveBeenCalledWith('lost');
    sky.stop();
  });

  it('кадр — одна отрисовка всех частиц: по 6 вершин на частицу', () => {
    const { gl, calls } = fakeGl();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === 'webgl2' ? gl : null)) as never);
    const sky = createCinemaSky(ctx());
    tick(16.7, 3);
    const draws = calls.drawArrays ?? [];
    expect(draws).toHaveLength(3);
    const n = draws[2]![2] as number;
    expect(n % 6).toBe(0);
    // частиц много — «Кино» в разы гуще «Лёгкого», а на блоки ложится столько же
    expect(n / 6).toBeGreaterThan(particleCount(SEASON_PRESETS.winter.count, 390, 844) * 20);
    expect(sky.landers()).toHaveLength(particleCount(SEASON_PRESETS.winter.count, 390, 844));
    sky.stop();
  });

  it('WebGL отобрали — небо просит понизить режим', () => {
    const { gl } = fakeGl();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => (kind === 'webgl2' ? gl : null)) as never);
    const sky = createCinemaSky(ctx());
    const demote = vi.fn();
    sky.onDemote = demote;
    host.querySelector('canvas')!.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(demote).toHaveBeenCalledWith('lost');
    sky.stop();
  });
});
