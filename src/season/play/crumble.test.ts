import { describe, expect, it } from 'vitest';
import { makeDebris, stepDebris } from './crumble';
import { area } from './rules';

const rnd = () => 0.5;
const floor = { left: 0, right: 400, y: 200 };

describe('разрушение', () => {
  it('куски несут весь снег и разлетаются по направлению удара', () => {
    const d = makeDebris([{ x: 100, y: 180, r: 20 }], { vx: 600, vy: 0 }, rnd);
    expect(d.chunks.length).toBeGreaterThan(6);
    expect(d.chunks.reduce((s, c) => s + c.snow, 0)).toBeCloseTo(area(20), 1);
    expect(d.chunks.reduce((s, c) => s + c.vx, 0)).toBeGreaterThan(0);
  });
  it('ни один кусок не начинает ниже низа комка', () => {
    const d = makeDebris([{ x: 100, y: 180, r: 20 }], { vx: 0, vy: 0 }, Math.random);
    for (const c of d.chunks) expect(c.y + c.r).toBeLessThanOrEqual(200 + 1e-9);
  });
  it('упавшие на блок куски не проваливаются сквозь него', () => {
    const wide = { left: -2000, right: 2000, y: 200 };
    const d = makeDebris([{ x: 200, y: 100, r: 24 }], { vx: 0, vy: 0 }, Math.random);
    for (let i = 0; i < 100; i++) {
      stepDebris(d, 1 / 60, [wide], () => undefined);
      for (const c of d.chunks) expect(c.y).toBeLessThanOrEqual(wide.y);
    }
  });
  it('куски падают на блок, тают и отдают снег ровно один раз', () => {
    const d = makeDebris([{ x: 200, y: 100, r: 20 }], { vx: 0, vy: 0 }, Math.random);
    let got = 0;
    let alive = true;
    for (let i = 0; i < 600 && alive; i++) alive = stepDebris(d, 1 / 60, [floor], (_x, snow) => (got += snow));
    expect(alive).toBe(false);
    expect(got).toBeLessThanOrEqual(area(20) + 1e-6);
    expect(got).toBeGreaterThan(area(20) * 0.6);
  });
});
