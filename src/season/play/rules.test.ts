import { describe, expect, it } from 'vitest';
import { capClear, capFill, capVolume, makeCap } from '../pile';
import { area, BALL_MAX, carve, collide, heap, merges, radiusOf, slump, stackOn, step, type Body, type Floor } from './rules';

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

describe('инерция и толчки', () => {
  const rest = (p: Partial<Body>) => body({ y: floor.y - 10, ...p });
  const run = (b: Body, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) step(b, 1 / 60, [floor]);
  };
  it('толкнутый комок катится дальше и постепенно останавливается', () => {
    const b = rest({ x: 50, vx: 200 });
    run(b, 0.3);
    expect(b.x).toBeGreaterThan(90);
    expect(b.vx).toBeGreaterThan(0);
    run(b, 6);
    expect(b.vx).toBe(0);
    expect(b.x).toBeLessThan(floor.right);
  });
  it('докатившись до края, комок падает', () => {
    const b = rest({ x: 380, vx: 300 });
    run(b, 1);
    expect(b.x).toBeGreaterThan(floor.right);
    expect(b.y).toBeGreaterThan(floor.y);
  });
  it('комок толкает другой и отдаёт ему скорость', () => {
    const a = rest({ x: 100, vx: 300 });
    const b = rest({ x: 118 });
    expect(collide(a, b)).toBe(true);
    expect(b.vx).toBeGreaterThan(150);
    expect(a.vx).toBeLessThan(150);
    expect(b.x - a.x).toBeGreaterThanOrEqual(a.r + b.r - 1e-6);
  });
  it('тяжёлый комок лёгкий почти не замечает', () => {
    const big = rest({ x: 100, r: 22, vx: 300 });
    const small = rest({ x: 125, r: 7 });
    collide(big, small);
    expect(big.vx).toBeGreaterThan(200);
    expect(small.vx).toBeGreaterThan(big.vx);
  });
  it('не касаются — ничего не меняется', () => {
    const a = rest({ x: 100, vx: 300 });
    expect(collide(a, rest({ x: 200 }))).toBe(false);
    expect(a.vx).toBe(300);
  });
});

describe('слияние с сугробом и осыпание', () => {
  it('брошенный в снег комок сливается, положенный мягко — нет', () => {
    expect(merges(400, 10)).toBe(true);
    expect(merges(80, 10)).toBe(false);
  });
  it('на голом блоке сливаться не с чем', () => {
    expect(merges(400, 0)).toBe(false);
  });
  it('крутая горка осыпается в пологую, снег не теряется', () => {
    const cap = full();
    capClear(cap);
    cap.h[50] = 30;
    const before = capVolume(cap);
    slump(cap, 0, cap.h.length - 1);
    expect(cap.h[50]).toBeLessThan(18);
    expect(cap.h[52]).toBeGreaterThan(0);
    expect(capVolume(cap)).toBeCloseTo(before, 0);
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
  it('комок, подкатившийся сбоку, не запрыгивает головой', () => {
    expect(stackOn(body({ x: 85, y: 178, r: 18 }), base)).toBeNull();
  });
  it('из крошек снеговика не слепить', () => {
    expect(stackOn(body({ x: 100, y: 160, r: 5 }), base)).toBeNull();
  });
});
