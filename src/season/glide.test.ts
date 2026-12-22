import { describe, expect, it } from 'vitest';
import { glidePath, type GlideFrom } from './glide';

const from: GlideFrom = { x: 100, vy: 40, wind: 10, sway: 30, spin: 0.05, roll: 0, phase: 1.3 };

describe('полёт листа, лепестка и семечка', () => {
  it('путь идёт сверху донизу, время растёт, а в среднем частица падает со скоростью из пресета', () => {
    for (const kind of ['leaf', 'petal', 'seed'] as const) {
      const path = glidePath(kind, from, -20, 860, 0, 1);
      const last = path[path.length - 1]!;
      expect(path[0]!.y, kind).toBe(-20);
      expect(last.y, kind).toBeGreaterThanOrEqual(860);
      for (let i = 1; i < path.length; i++) expect(path[i]!.t).toBeGreaterThan(path[i - 1]!.t);
      expect(880 / last.t, kind).toBeGreaterThan(40 * 0.85);
      expect(880 / last.t, kind).toBeLessThan(40 * 1.15);
    }
  });

  it('лист качается и кувыркается, семечко висит зонтиком вверх', () => {
    const leaf = glidePath('leaf', from, -20, 860, 0, 1);
    const seed = glidePath('seed', { ...from, spin: 0 }, -20, 860, 0, 1);
    const range = (a: number[]) => Math.max(...a) - Math.min(...a);
    expect(range(leaf.map((p) => p.roll))).toBeGreaterThan(1);
    expect(range(leaf.map((p) => p.pitch))).toBeGreaterThan(2);
    expect(Math.max(...seed.map((p) => Math.abs(p.roll)))).toBeLessThan(0.4);
    expect(seed.every((p) => p.pitch === 0)).toBe(true);
  });

  it('очень медленная частица не даёт бесконечного пути', () => {
    expect(glidePath('seed', { ...from, vy: 0.01 }, -20, 5000, 0, 1).length).toBeLessThanOrEqual(260);
  });
});
