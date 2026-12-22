import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../snow/physics';
import { launch, makeShow, MAX_SPARKS, program, quiet, SHELL_KINDS, step } from './show';

const DT = 1 / 60;

describe('физика салюта', () => {
  it('ракета разрывается там, куда нажали', () => {
    const rnd = mulberry32(1);
    const s = makeShow(390, 844);
    launch(s, { x: 120, y: 250, kind: 'peony' }, rnd);
    for (let i = 0; i < 400 && s.flashes.length === 0; i++) step(s, DT, rnd);
    expect(Math.abs(s.flashes[0]!.x - 120)).toBeLessThan(12);
    expect(Math.abs(s.flashes[0]!.y - 250)).toBeLessThan(12);
  });

  it('каждый вид заряда даёт искры, и все они догорают', () => {
    for (const kind of SHELL_KINDS) {
      const rnd = mulberry32(2);
      const s = makeShow(390, 844);
      launch(s, { kind }, rnd);
      let most = 0;
      for (let i = 0; i < 60 * 9; i++) {
        step(s, DT, rnd);
        most = Math.max(most, s.sparks.length);
      }
      expect(most, kind).toBeGreaterThan(50);
      expect(quiet(s), kind).toBe(true);
    }
  });

  it('искры надписи встают на свои места', () => {
    const rnd = mulberry32(3);
    const s = makeShow(390, 844);
    launch(s, { x: 195, y: 250, text: [[-50, 10], [50, -10]] }, rnd);
    for (let i = 0; i < 400 && s.flashes.length === 0; i++) step(s, DT, rnd);
    for (let i = 0; i < 90; i++) step(s, DT, rnd);
    const placed = s.sparks.filter((p) => p.to);
    expect(placed).toHaveLength(2);
    for (const p of placed) expect(Math.hypot(p.x - p.to!.x, p.y - p.to!.y)).toBeLessThan(1);
  });

  it('сколько ни нажимай, искр не больше предела; представление идёт по порядку времени', () => {
    const rnd = mulberry32(4);
    const s = makeShow(390, 844);
    for (let i = 0; i < 60; i++) launch(s, {}, rnd);
    for (let i = 0; i < 300; i++) {
      step(s, DT, rnd);
      expect(s.sparks.length).toBeLessThanOrEqual(MAX_SPARKS);
    }
    const times = program([[0, 0]]).map((p) => p.at);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });
});
