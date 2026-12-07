import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capSparkles, COLUMN, makeCap } from './pile';
import { particleSprites, snowSprites } from './sprites';

/** В jsdom нет холста: подставляем 2D-контекст, который принимает любые вызовы и ничего не рисует. */
function fakeContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined };
  return new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (key in target) return target[key as string];
      if (key === 'createRadialGradient' || key === 'createLinearGradient') return () => gradient;
      return () => undefined;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext() as never);
});
afterEach(() => vi.restoreAllMocks());

describe('картинки снега', () => {
  it('у зимы шесть видов хлопьев: три кома, пластинка и два дендрита; кристаллы крупнее и вращаются', () => {
    const s = snowSprites('winter', false, 1);
    expect(s.flakes).toHaveLength(6);
    const crystals = s.flakes.filter((f) => f.turn);
    expect(crystals).toHaveLength(3);
    expect(s.flakes.slice(4).every((f) => f.turn && f.boost > 1)).toBe(true);
    // комья встречаются чаще всего: как в настоящем снегопаде
    expect(s.flakes[0]!.weight).toBeGreaterThan(s.flakes[3]!.weight);
    for (const f of s.flakes) expect(f.half).toBeGreaterThanOrEqual(f.r);
    expect(s.bokeh).not.toBeNull();
    expect(s.haze).not.toBeNull();
  });

  it('у метели вдобавок два штриха по ветру (не вращаются)', () => {
    const s = snowSprites('blizzard', true, 2);
    expect(s.flakes).toHaveLength(8);
    expect(s.flakes.filter((f) => !f.turn).length).toBe(5);
  });

  it('частицы зимы для старого кода — те же хлопья', () => {
    expect(particleSprites('winter', false, 1)).toHaveLength(6);
  });
});

describe('искорки на сугробе', () => {
  it('около одной на 40 px, только где снега больше 3 px, и на одних и тех же местах', () => {
    const cap = makeCap(400, 12, 0);
    cap.h.fill(6);
    const a = capSparkles(cap, 1.7);
    expect(a.length).toBeGreaterThanOrEqual(7);
    expect(a.length).toBeLessThanOrEqual(13);
    expect(capSparkles(cap, 1.7)).toEqual(a);
    cap.h.fill(2);
    expect(capSparkles(cap, 1.7)).toEqual([]);
    for (const p of a) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(cap.h.length * COLUMN);
      expect(p.depth).toBeGreaterThan(0);
      expect(p.depth).toBeLessThanOrEqual(1);
    }
  });
});
