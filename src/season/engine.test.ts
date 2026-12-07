import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sky } from './sky/types';
import { dropAnimate, fakeAnimate, fakeCanvas } from './testCanvas';

/** Поддельное небо «Живого»/«Кино»: запоминает, что с ним делали. */
const made = vi.hoisted(() => ({ live: [] as Sky[], cinema: [] as Sky[], hints: { cores: 8, memoryGb: 8, saveData: false, lowBattery: false, webgl: 'hardware' as const } as { cores: number; memoryGb: number | null; saveData: boolean; lowBattery: boolean; webgl: 'none' | 'software' | 'hardware' } }));
const fakeSky = (): Sky => ({ resize: vi.fn(), theme: vi.fn(), scroll: vi.fn(), landers: () => [], respawn: vi.fn(), pause: vi.fn(), resume: vi.fn(), stop: vi.fn() });
vi.mock('./sky/canvas2d', () => ({ createLiveSky: () => (made.live.push(fakeSky()), made.live[made.live.length - 1]!) }));
vi.mock('./sky/webgl', () => ({ createCinemaSky: () => (made.cinema.push(fakeSky()), made.cinema[made.cinema.length - 1]!) }));
vi.mock('./snow/tier', async (orig) => ({ ...(await orig<typeof import('./snow/tier')>()), readHints: async () => made.hints }));

const { startSeason } = await import('./engine');

const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
const tierNow = () => document.documentElement.getAttribute('data-snow-tier');

let sky: HTMLElement;
let ground: HTMLElement;
beforeEach(() => {
  made.live.length = 0;
  made.cinema.length = 0;
  made.hints = { cores: 8, memoryGb: 8, saveData: false, lowBattery: false, webgl: 'hardware' };
  localStorage.clear();
  fakeCanvas();
  fakeAnimate();
  sky = document.createElement('div');
  ground = document.createElement('div');
  document.body.append(sky, ground);
});
afterEach(() => {
  vi.restoreAllMocks();
  dropAnimate();
  sky.remove();
  ground.remove();
});

describe('режимы снега в движке', () => {
  it('«Лёгкий» — частицы на Web Animations, ленивые файлы не грузятся', async () => {
    const stop = startSeason(sky, ground, 'winter', 'lite');
    await settle();
    expect(tierNow()).toBe('lite');
    expect(sky.querySelectorAll('.season-flake').length).toBeGreaterThan(0);
    expect(made.live).toHaveLength(0);
    expect(made.cinema).toHaveLength(0);
    stop();
    expect(tierNow()).toBeNull();
  });

  it('«Живой» — сначала «Лёгкий», после загрузки файла заменяется', async () => {
    const stop = startSeason(sky, ground, 'winter', 'live');
    expect(sky.querySelectorAll('.season-flake').length).toBeGreaterThan(0);
    await settle();
    expect(made.live).toHaveLength(1);
    expect(tierNow()).toBe('live');
    expect(sky.querySelectorAll('.season-flake')).toHaveLength(0);
    stop();
    expect(made.live[0]!.stop).toHaveBeenCalled();
  });

  it('остановили, пока грузился файл — ничего не создаётся', async () => {
    const stop = startSeason(sky, ground, 'winter', 'cinema');
    stop();
    await settle();
    expect(made.cinema).toHaveLength(0);
    expect(tierNow()).toBeNull();
  });

  it('не снег — режимов нет, атрибута нет', async () => {
    const stop = startSeason(sky, ground, 'autumn', 'cinema');
    await settle();
    expect(made.cinema).toHaveLength(0);
    expect(tierNow()).toBeNull();
    stop();
  });

  it('«Авто» на мощном устройстве — «Кино»; тормозит — «Живой», и это запоминается', async () => {
    const stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    expect(tierNow()).toBe('cinema');
    made.cinema[0]!.onDemote!('slow');
    await settle();
    expect(tierNow()).toBe('live');
    expect(made.cinema[0]!.stop).toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('finora-snow-demote')!)).toMatchObject({ from: 'cinema', count: 1 });
    stop();
  });

  it('ручной выбор при тормозах не понижается', async () => {
    const stop = startSeason(sky, ground, 'winter', 'cinema');
    await settle();
    made.cinema[0]!.onDemote!('slow');
    await settle();
    expect(tierNow()).toBe('cinema');
    expect(made.live).toHaveLength(0);
    stop();
  });

  it('WebGL потерян — «Живой» даже при ручном «Кино»', async () => {
    const stop = startSeason(sky, ground, 'winter', 'cinema');
    await settle();
    made.cinema[0]!.onDemote!('lost');
    await settle();
    expect(tierNow()).toBe('live');
    stop();
  });

  it('за один сеанс «Кино» → «Живой» → «Лёгкий» — одно понижение сеанса, и оно помнит, до какого режима спускались', async () => {
    const stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    made.cinema[0]!.onDemote!('slow');
    await settle();
    made.live[0]!.onDemote!('slow');
    await settle();
    expect(tierNow()).toBe('lite');
    expect(JSON.parse(localStorage.getItem('finora-snow-demote')!)).toMatchObject({ from: 'cinema', to: 'lite', count: 1 });
    stop();
  });

  it('телефон нагрелся через несколько минут — понижение всё равно считается вторым подряд', async () => {
    localStorage.setItem('finora-snow-demote', JSON.stringify({ from: 'cinema', to: 'live', count: 1, at: Date.now() }));
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    t = 5 * 60_000;
    made.cinema[0]!.onDemote!('slow');
    await settle();
    expect(JSON.parse(localStorage.getItem('finora-snow-demote')!)).toMatchObject({ from: 'cinema', count: 2 });
    stop();
  });

  it('сеанс без тормозов дольше минуты на виду — серия сбрасывается при остановке; скрытое время не считается', async () => {
    const seed = JSON.stringify({ from: 'cinema', to: 'live', count: 1, at: Date.now() });
    let t = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    localStorage.setItem('finora-snow-demote', seed);
    let stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    t = 10 * 60_000;
    stop();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    expect(localStorage.getItem('finora-snow-demote')).toBe(seed);
    stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    t += 61_000;
    stop();
    expect(localStorage.getItem('finora-snow-demote')).toBeNull();
  });

  it('ограниченный «Живым» снова тормозит — дальше «Лёгкий», а не обратно «Кино»', async () => {
    localStorage.setItem('finora-snow-demote', JSON.stringify({ from: 'cinema', to: 'live', count: 2, at: Date.now() }));
    let stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    expect(tierNow()).toBe('live');
    made.live[0]!.onDemote!('slow');
    await settle();
    stop();
    stop = startSeason(sky, ground, 'winter', 'auto');
    await settle();
    expect(tierNow()).toBe('lite');
    stop();
  });

  it('адресная строка спряталась — «Живой» получает новую высоту без перезапуска', async () => {
    const h0 = window.innerHeight;
    const stop = startSeason(sky, ground, 'winter', 'live');
    await settle();
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: h0 + 80 });
    window.dispatchEvent(new Event('resize'));
    expect(made.live[0]!.resize).toHaveBeenLastCalledWith(window.innerWidth, h0 + 80, expect.any(Number));
    expect(made.live).toHaveLength(1);
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: h0 });
    stop();
  });

  it('скрытая вкладка ставит небо на паузу', async () => {
    const stop = startSeason(sky, ground, 'winter', 'live');
    await settle();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(made.live[0]!.pause).toHaveBeenCalled();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(made.live[0]!.resume).toHaveBeenCalled();
    stop();
  });
});
