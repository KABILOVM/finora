import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { particleCount } from '../pile';
import { SEASON_PRESETS } from '../presets';
import type { SeasonKind } from '../season';
import { animations, dropAnimate, fakeAnimate, fakeCanvas } from '../testCanvas';
import { createLiteSky } from './lite';
import type { SkyCtx } from './types';

let host: HTMLElement;
beforeEach(() => {
  fakeCanvas();
  fakeAnimate();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  vi.restoreAllMocks();
  dropAnimate();
  host.remove();
});

const ctx = (season: SeasonKind): SkyCtx => ({ host, preset: SEASON_PRESETS[season], season, w: 390, h: 844, dpr: 1, dark: false, fps: 60 });

describe('«Лёгкий» — небо на Web Animations', () => {
  it('не снег — глубина без планов: на блоки ложится столько частиц, сколько в пресете, дальние и ближние — сверх того', () => {
    const sky = createLiteSky(ctx('spring'));
    const { count, depth } = SEASON_PRESETS.spring;
    expect(host.querySelectorAll('.season-flake')).toHaveLength(count + Math.round(count * depth!.far) + Math.round(count * depth!.near));
    expect(host.querySelector('.season-plane')).toBeNull();
    expect(sky.landers()).toHaveLength(particleCount(SEASON_PRESETS.spring.count, 390, 844));
    sky.stop();
  });

  it('снег — три плана глубины; на блоки ложится столько же хлопьев, сколько раньше; плюс дальний «туман» и боке', () => {
    const sky = createLiteSky(ctx('winter'));
    const n = particleCount(SEASON_PRESETS.winter.count, 390, 844);
    expect(host.querySelectorAll('.season-plane')).toHaveLength(3);
    expect(sky.landers()).toHaveLength(n);
    expect(host.querySelectorAll('.season-flake').length).toBeGreaterThan(n);
    sky.stop();
  });

  it('путь снежинки рассчитан физикой: точка пути каждые 0,25 с (раньше — раз в секунду)', () => {
    const sky = createLiteSky(ctx('winter'));
    const flakes = animations.filter((a) => a.target.classList.contains('season-flake'));
    expect(flakes.length).toBeGreaterThan(0);
    for (const a of flakes) {
      const ms = (a.options as KeyframeAnimationOptions).duration as number;
      expect(a.keyframes.length).toBeGreaterThanOrEqual(Math.floor(ms / 1000 / 0.25));
    }
    sky.stop();
  });

  it('планы сносит общий порыв ветра: у каждого плана своя бесконечная анимация сдвига', () => {
    const sky = createLiteSky(ctx('blizzard'));
    const planes = animations.filter((a) => a.target.classList.contains('season-plane'));
    expect(planes).toHaveLength(3);
    for (const a of planes) expect((a.options as KeyframeAnimationOptions).iterations).toBe(Infinity);
    sky.stop();
  });

  it('снежинка, закончившая круг, пересчитывает путь, но остаётся в списке тех, что могут лечь', () => {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const sky = createLiteSky(ctx('winter'));
    const n = sky.landers().length;
    t += 10 * 60_000; // за десять минут все долетели до низа хотя бы раз
    expect(sky.landers()).toHaveLength(n);
    sky.stop();
  });

  it('легло — запускается сверху заново', () => {
    const sky = createLiteSky(ctx('winter'));
    const first = sky.landers()[0]!;
    sky.respawn(first.id);
    const again = sky.landers().find((l) => l.id === first.id)!;
    expect(again.y).toBeLessThan(0);
    sky.stop();
  });

  it('остановка убирает за собой всё', () => {
    const sky = createLiteSky(ctx('winter'));
    sky.stop();
    expect(host.children).toHaveLength(0);
  });
});
