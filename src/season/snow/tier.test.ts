import { describe, expect, it } from 'vitest';
import { afterDemotion, afterStable, capByMemo, FrameGuard, lower, pickTier, readHints, readMemo, resolveTier, writeMemo, type DeviceHints } from './tier';

const DAY = 86_400_000;
const hints = (over: Partial<DeviceHints> = {}): DeviceHints => ({ cores: 8, memoryGb: 8, saveData: false, lowBattery: false, webgl: 'hardware', ...over });

describe('выбор режима по устройству', () => {
  it.each([
    ['экономия трафика', hints({ saveData: true }), 'lite'],
    ['низкий заряд', hints({ lowBattery: true }), 'lite'],
    ['2 ядра', hints({ cores: 2 }), 'lite'],
    ['2 ГБ памяти', hints({ memoryGb: 2 }), 'lite'],
    ['программный WebGL', hints({ webgl: 'software' }), 'live'],
    ['мощный, память неизвестна (Safari)', hints({ memoryGb: null }), 'cinema'],
    ['4 ядра', hints({ cores: 4 }), 'live'],
    ['8 ядер, 3 ГБ', hints({ memoryGb: 3 }), 'live'],
  ] as const)('%s → %s', (_name, h, tier) => {
    expect(pickTier(h)).toBe(tier);
  });

  it('шаг вниз: Кино → Живой → Лёгкий → Лёгкий', () => {
    expect(lower('cinema')).toBe('live');
    expect(lower('live')).toBe('lite');
    expect(lower('lite')).toBe('lite');
  });
});

describe('память о понижении', () => {
  it('первое понижение не ограничивает следующий запуск, второе подряд — ограничивает', () => {
    const m1 = afterDemotion(null, 'cinema', 0);
    expect(m1).toEqual({ from: 'cinema', count: 1, at: 0 });
    expect(capByMemo('cinema', m1, DAY)).toBe('cinema');
    const m2 = afterDemotion(m1, 'cinema', DAY);
    expect(m2.count).toBe(2);
    expect(capByMemo('cinema', m2, DAY * 2)).toBe('live');
    // ниже запомненного режим не трогается
    expect(capByMemo('lite', m2, DAY * 2)).toBe('lite');
  });

  it('через 7 дней запомненное понижение не действует, а новое начинает серию заново', () => {
    const m2 = { from: 'cinema' as const, count: 2, at: 0 };
    expect(capByMemo('cinema', m2, 8 * DAY)).toBe('cinema');
    expect(afterDemotion(m2, 'cinema', 8 * DAY).count).toBe(1);
    expect(afterDemotion(m2, 'live', DAY).count).toBe(1);
  });

  it('сеанс без тормозов в том же режиме сбрасывает серию', () => {
    const m1 = { from: 'live' as const, count: 1, at: 0 };
    expect(afterStable(m1, 'live')).toBeNull();
    expect(afterStable(m1, 'cinema')).toBe(m1);
    expect(afterStable(null, 'live')).toBeNull();
  });
});

describe('resolveTier', () => {
  it('«Авто» — по устройству и на 30 кадрах/с', () => {
    expect(resolveTier('auto', hints(), null, 0)).toEqual({ tier: 'cinema', fps: 30, auto: true });
    expect(resolveTier('auto', hints(), { from: 'cinema', count: 2, at: 0 }, DAY)).toEqual({ tier: 'live', fps: 30, auto: true });
  });

  it('ручной выбор — 60 кадров/с; «Кино» без WebGL — «Живой»', () => {
    expect(resolveTier('cinema', hints({ webgl: 'none' }), null, 0)).toEqual({ tier: 'live', fps: 60, auto: false });
    expect(resolveTier('cinema', hints({ webgl: 'software', cores: 2 }), null, 0)).toEqual({ tier: 'cinema', fps: 60, auto: false });
    expect(resolveTier('lite', hints(), null, 0)).toEqual({ tier: 'lite', fps: 60, auto: false });
  });
});

describe('FrameGuard: защита от тормозов', () => {
  const run = (g: FrameGuard, from: number, ms: number, count: number): { now: number; hit: boolean } => {
    let now = from;
    let hit = false;
    for (let i = 0; i < count; i++) {
      now += ms;
      if (g.frame(now)) hit = true;
    }
    return { now, hit };
  };

  it('ровные 30 кадров/с — не тормоза', () => {
    const g = new FrameGuard(30);
    g.reset(0);
    expect(run(g, 0, 33, 100).hit).toBe(false);
  });

  it('устойчиво ~17 кадров/с при цели 30 — тормоза', () => {
    const g = new FrameGuard(30);
    g.reset(0);
    expect(run(g, 0, 60, 60).hit).toBe(true);
  });

  it('пауза (вкладка спала) — не тормоза', () => {
    const g = new FrameGuard(30);
    g.reset(0);
    let { now } = run(g, 0, 33, 40);
    now += 5000;
    expect(g.frame(now)).toBe(false);
    expect(run(g, now, 33, 100).hit).toBe(false);
  });

  it('первая секунда после запуска не считается', () => {
    const g = new FrameGuard(30);
    g.reset(0);
    expect(run(g, 0, 100, 9).hit).toBe(false);
  });
});

describe('чтение с устройства', () => {
  it('память о понижении переживает перезапуск; испорченная запись — памяти нет', () => {
    localStorage.clear();
    expect(readMemo()).toBeNull();
    writeMemo({ from: 'cinema', count: 2, at: 5 });
    expect(readMemo()).toEqual({ from: 'cinema', count: 2, at: 5 });
    localStorage.setItem('finora-snow-demote', '{"from":"ultra"}');
    expect(readMemo()).toBeNull();
    writeMemo(null);
    expect(localStorage.getItem('finora-snow-demote')).toBeNull();
  });

  it('без WebGL (тестовая среда) — webgl: none, ядра — число', async () => {
    const h = await readHints();
    expect(h.webgl).toBe('none');
    expect(h.cores).toBeGreaterThan(0);
  });
});
