import { describe, expect, it } from 'vitest';
import { capClear, capFill, capVolume, makeCap } from '../pile';
import { area, BALL_MAX, carve, heap, radiusOf, stackOn, step, type Body, type Floor } from './rules';

const full = () => {
  const cap = makeCap(400, 18, 16);
  capFill(cap, 1, () => 0.9);
  return cap;
};
const body = (p: Partial<Body> = {}): Body => ({ x: 100, y: 0, r: 10, vx: 0, vy: 0, ...p });
const floor: Floor = { left: 0, right: 400, y: 200 };

describe('зачерпывание снега', () => {
  it('убирает снег только под комком и отдаёт, сколько убрано', () => {
    const cap = full();
    const before = capVolume(cap);
    const taken = carve(cap, 200, 12);
    expect(taken).toBeGreaterThan(0);
    expect(capVolume(cap)).toBeCloseTo(before - taken, 1);
    expect(cap.h[Math.floor(200 / 4)]).toBeLessThan(2);
    expect(cap.h[10]).toBeGreaterThan(10);
  });
  it('с пустого блока взять нечего', () => {
    const cap = full();
    capClear(cap);
    expect(carve(cap, 200, 12)).toBe(0);
  });
  it('рассыпанный снег возвращается горкой и не выше полутора пределов', () => {
    const cap = full();
    capClear(cap);
    heap(cap, 200, 5000);
    expect(capVolume(cap)).toBeGreaterThan(0);
    for (let i = 0; i < cap.h.length; i++) expect(cap.h[i]).toBeLessThanOrEqual(cap.limit[i]! * 1.6 + 1e-3);
  });
  it('комок растёт с собранным снегом, но не больше предела', () => {
    expect(radiusOf(area(10) + 500)).toBeGreaterThan(10);
    expect(radiusOf(1e9)).toBe(BALL_MAX);
  });
});

describe('полёт комка', () => {
  it('падает и останавливается на блоке', () => {
    const b = body({ y: 140 });
    for (let i = 0; i < 300; i++) step(b, 1 / 60, [floor]);
    expect(b.y).toBeCloseTo(floor.y - b.r, 0);
    expect(Math.abs(b.vy)).toBeLessThan(1);
    expect(Math.abs(b.vx)).toBeLessThan(1);
  });
  it('мимо блока летит дальше вниз', () => {
    const b = body({ x: 900 });
    for (let i = 0; i < 120; i++) step(b, 1 / 60, [floor]);
    expect(b.y).toBeGreaterThan(floor.y);
  });
  it('брошенный с силой разбивается, положенный — нет', () => {
    const fall = (b: Body) => {
      for (let i = 0; i < 300; i++) {
        const r = step(b, 1 / 60, [floor]);
        if (r !== 'air') return r;
      }
      return 'air';
    };
    expect(fall(body({ y: 100, vy: 900 }))).toBe('smash');
    expect(fall(body({ y: 160 }))).toBe('rest');
  });
  it('снизу вверх блок не держит', () => {
    const b = body({ y: 300, vy: -900 });
    step(b, 0.05, [floor]);
    expect(b.y).toBeLessThan(300);
  });
});

describe('снеговик', () => {
  const base = body({ x: 100, y: 180, r: 20 });
  it('комок, положенный сверху, становится головой меньше туловища', () => {
    const s = stackOn(body({ x: 106, y: 150, r: 20 }), base);
    expect(s).not.toBeNull();
    expect(s!.head).toBeLessThan(s!.body);
  });
  it('комок сбоку или далеко сверху не считается', () => {
    expect(stackOn(body({ x: 140, y: 150 }), base)).toBeNull();
    expect(stackOn(body({ x: 100, y: 60 }), base)).toBeNull();
  });
  it('из крошек снеговика не слепить', () => {
    expect(stackOn(body({ x: 100, y: 160, r: 5 }), base)).toBeNull();
  });
});
