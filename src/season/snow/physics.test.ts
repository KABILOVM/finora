import { describe, expect, it } from 'vitest';
import { SEASON_PRESETS } from '../presets';
import { bakePath, curl, envFor, gust, gustDrift, GUST_PERIOD, mulberry32, noise3, step, terminalVelocity, type Body, type SnowEnv } from './physics';

const calm: SnowEnv = { vy: [30, 60], wind: 0, gustPx: 0, turbulence: 0, flutter: 0, h: 800, seed: 1 };
const body = (over: Partial<Body> = {}): Body => ({ x: 100, y: 0, vx: 0, vy: 0, size01: 0.5, z: 0.5, tau: 0.5, phase: 0, ...over });

describe('предельная скорость', () => {
  it('растёт с размером и на краях равна границам пресета', () => {
    expect(terminalVelocity(0, [30, 60])).toBe(30);
    expect(terminalVelocity(1, [30, 60])).toBe(60);
    let prev = -Infinity;
    for (let s = 0; s <= 1; s += 0.1) {
      const v = terminalVelocity(s, [30, 60]);
      expect(v).toBeGreaterThan(prev);
      prev = v;
    }
  });
});

describe('шум и ветер', () => {
  it('noise3 в [-1, 1] и непрерывен', () => {
    const rnd = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const x = rnd() * 50;
      const y = rnd() * 50;
      const t = rnd() * 50;
      const n = noise3(x, y, t);
      expect(n).toBeGreaterThanOrEqual(-1);
      expect(n).toBeLessThanOrEqual(1);
      expect(Math.abs(n - noise3(x + 0.001, y, t))).toBeLessThan(0.01);
    }
  });

  it('вихревое поле curl почти без дивергенции (воздух не «исчезает» и не «появляется»)', () => {
    const rnd = mulberry32(3);
    const e = 0.01;
    let maxV = 0;
    let maxDiv = 0;
    for (let i = 0; i < 200; i++) {
      const x = rnd() * 400;
      const y = rnd() * 800;
      const t = rnd() * 30;
      const [vx, vy] = curl(x, y, t, 120);
      maxV = Math.max(maxV, Math.hypot(vx, vy));
      const div = (curl(x + e, y, t, 120)[0] - curl(x - e, y, t, 120)[0]) / (2 * e) + (curl(x, y + e, t, 120)[1] - curl(x, y - e, t, 120)[1]) / (2 * e);
      maxDiv = Math.max(maxDiv, Math.abs(div));
    }
    expect(maxV).toBeGreaterThan(0);
    expect(maxDiv).toBeLessThan(0.05 * maxV);
  });

  it('порыв в [-1, 1] и не повторяется через минуту', () => {
    let differs = 0;
    for (let i = 0; i < 20; i++) {
      const t = i * 1.7;
      const g = gust(t, 5);
      expect(g).toBeGreaterThanOrEqual(-1);
      expect(g).toBeLessThanOrEqual(1);
      if (Math.abs(g - gust(t + 60, 5)) > 0.05) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  });

  it('снос порывом — интеграл порыва: производная сноса равна порыву', () => {
    for (const t of [0, 3.3, 17, 42.5, 91]) {
      const d = (gustDrift(t + 0.001, 5) - gustDrift(t - 0.001, 5)) / 0.002;
      expect(d).toBeCloseTo(gust(t, 5), 3);
    }
  });

  it('порыв и снос повторяются ровно через GUST_PERIOD: анимацию сдвига можно крутить по кругу без скачка', () => {
    for (const t of [0, 7, 33]) {
      expect(gust(t + GUST_PERIOD, 2)).toBeCloseTo(gust(t, 2), 9);
      expect(gustDrift(t + GUST_PERIOD, 2)).toBeCloseTo(gustDrift(t, 2), 9);
    }
    expect(GUST_PERIOD).toBe(100);
  });

  it('у метели ветер сильнее, чем у обычного снега', () => {
    const w = envFor('winter', 800, 1);
    const b = envFor('blizzard', 800, 1);
    expect(b.gustPx).toBeGreaterThan(w.gustPx);
    expect(b.turbulence).toBeGreaterThan(w.turbulence);
    expect(w.vy).toEqual(SEASON_PRESETS.winter.vy);
  });
});

describe('движение хлопья', () => {
  it('без ветра скорость падения за 5 с выходит на предельную', () => {
    const b = body();
    for (let t = 0; t < 5; t += 1 / 60) step(b, 1 / 60, t, calm);
    expect(b.vy).toBeCloseTo(terminalVelocity(0.5, calm.vy), 0);
    expect(Math.abs(b.vy - terminalVelocity(0.5, calm.vy)) / terminalVelocity(0.5, calm.vy)).toBeLessThan(0.01);
    expect(Math.abs(b.vx)).toBeLessThan(0.01);
  });

  it('ветер сносит хлопье по ветру', () => {
    const b = body();
    const windy: SnowEnv = { ...calm, wind: 40 };
    for (let t = 0; t < 3; t += 1 / 60) step(b, 1 / 60, t, windy);
    expect(b.x).toBeGreaterThan(100 + 40);
  });
});

describe('запечённый путь', () => {
  const env: SnowEnv = { ...calm, wind: 10, gustPx: 20, turbulence: 14, flutter: 6 };

  it('от верха до низа, точка каждые 0,25 с, не больше 240 точек', () => {
    const path = bakePath(body({ y: -30 }), env, -30, 830, 0);
    expect(path[0]!.y).toBe(-30);
    expect(path[path.length - 1]!.y).toBeGreaterThanOrEqual(830);
    expect(path.length).toBeLessThanOrEqual(240);
    for (let i = 1; i < path.length - 1; i++) expect(path[i]!.t - path[i - 1]!.t).toBeCloseTo(0.25, 5);
  });

  it('одинаковые входные данные — одинаковый путь', () => {
    const a = bakePath(body({ y: -30, phase: mulberry32(1)() }), env, -30, 830, 0);
    const b = bakePath(body({ y: -30, phase: mulberry32(1)() }), env, -30, 830, 0);
    expect(a).toEqual(b);
  });

  it('очень медленное хлопье обрывается на 240 точках', () => {
    const slow: SnowEnv = { ...calm, vy: [0.5, 0.5] };
    expect(bakePath(body({ y: -30 }), slow, -30, 830, 0).length).toBe(240);
  });
});
