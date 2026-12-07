import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { capSparkles, COLUMN, makeCap } from './pile';
import { BOKEH_STOPS, particleSprites, snowSprites } from './sprites';
import { fakeCanvas } from './testCanvas';


beforeEach(() => {
  fakeCanvas();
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

  it('крупный размытый хлопок — мягкий диск, а не пузырь: к краю он не ярче, чем в середине', () => {
    expect(BOKEH_STOPS[0]![0]).toBe(0);
    expect(BOKEH_STOPS[BOKEH_STOPS.length - 1]).toEqual([1, 0]);
    for (let i = 1; i < BOKEH_STOPS.length; i++) {
      expect(BOKEH_STOPS[i]![0]).toBeGreaterThan(BOKEH_STOPS[i - 1]![0]);
      expect(BOKEH_STOPS[i]![1]).toBeLessThanOrEqual(BOKEH_STOPS[i - 1]![1]);
    }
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
