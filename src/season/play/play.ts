/**
 * Игра со снегом на компьютере: мышью зачерпнуть из сугроба на карточке, скатать комок, бросить, положить один на другой — выйдет
 * снеговик; нажатие на него рассыпает снег обратно. Комки живут в том же слое, что и сугробы, и прокручиваются вместе со страницей.
 * Правила — rules.ts, рисунки — draw.ts. Движок снега (engine.ts) сообщает сюда о нажатиях и даёт блоки.
 */
import type { Cap } from '../pile';
import { COLUMN } from '../pile';
import { makeDebris, MELT, stepDebris, type Debris } from './crumble';
import { drawBall, drawDebris, drawSnowman, headLift } from './draw';
import { area, BALL_MAX, BALL_MIN, carve, collide, heap, HIT_SPEED, merges, radiusOf, speed, stackOn, step, type Body, type Floor } from './rules';

export interface Perch {
  el: Element;
  /** Левый верхний угол блока в координатах страницы. */
  left: number;
  top: number;
  width: number;
  cap: Cap | null;
}

export interface PlayHost {
  layer: HTMLElement;
  perches: () => Perch[];
  /** Начало слоя в координатах страницы. */
  origin: () => { x: number; y: number };
  /** Сугроб на блоке изменился: перерисовать. */
  changed: (el: Element) => void;
  /** Снежные брызги в точке экрана. */
  puff: (x: number, y: number, count: number) => void;
  dark: () => boolean;
  dpr: () => number;
}

export interface SnowPlay {
  /** true — нажали на снег, комок или снеговика: дальше это наша забота. */
  down: (e: PointerEvent) => boolean;
  /** true — это было движение игры: стряхивать снег с блока не нужно. */
  up: (e: PointerEvent) => boolean;
  /** Блоки сдвинулись или сменилась тема: поставить всё на место. */
  sync: (repaint?: boolean) => void;
  stop: () => void;
}

interface Item extends Body {
  canvas: HTMLCanvasElement;
  /** Сколько в комке снега, px². */
  snow: number;
  /** Радиус головы: есть — это снеговик. */
  head: number;
  /** Лежит на блоке: на каком и где относительно него. */
  rest: { el: Element; dx: number } | null;
  /** Летит или катится сам. */
  flying: boolean;
  /** На сколько повернулся, катаясь, рад. */
  turn: number;
  drawn: string;
}

const MAX_ITEMS = 8;
/** Столько нужно провести мышью по снегу, чтобы под ней скатался комок: случайное пересечение края не считается. */
const SWEEP = 14;
/** Комок меньше этого, брошенный под мышью, рассыпается обратно. */
const KEEP = 9;
/** За сколько комок оседает в сугроб, с. */
const SINK_TIME = 0.3;
/** Быстрее этого мышь комок не разгоняет, px/с. */
const PUSH_MAX = 900;
/** Размер холста осколков и его положение относительно удара. */
const BURST_W = 520;
const BURST_H = 320;
/** Выше этого над блоком мышь уже не катит комок, а несёт его. */
const LIFT = 46;
/** Что нельзя перехватывать: под мышью кнопка, ссылка или поле. */
const CONTROLS = 'a, button, input, select, textarea, label, summary, [role="button"], [role="dialog"], header, nav';

export function createSnowPlay(host: PlayHost): SnowPlay {
  const items: Item[] = [];
  let grab: {
    id: number;
    item: Item | null;
    perch: Perch | null;
    sx: number;
    sy: number;
    moved: boolean;
    trail: { x: number; y: number; t: number }[];
  } | null = null;
  let mouse = { x: 0, y: 0 };
  /** Мышь идёт по снегу без нажатия: с какого места и какой комок под ней катится. */
  let sweep: { perch: Element; from: number; item: Item | null; x: number; at: number; vx: number } | null = null;
  /** Комки, которые сейчас оседают в сугроб: их уже не взять. */
  const sinking: { it: Item; perch: Element; r: number; done: number }[] = [];
  const bursts: { debris: Debris; canvas: HTMLCanvasElement; ox: number; oy: number }[] = [];
  let frame = 0;
  let last = 0;
  let cursor = '';

  const page = (e: PointerEvent) => ({ x: e.clientX + window.scrollX, y: e.clientY + window.scrollY });

  const setCursor = (next: string) => {
    if (next === cursor) return;
    cursor = next;
    if (next) document.documentElement.setAttribute('data-snow-grab', next);
    else document.documentElement.removeAttribute('data-snow-grab');
  };

  const draw = (it: Item) => {
    const half = Math.ceil((it.head ? it.r * 1.7 : it.r * 1.15) + 2);
    const up = Math.ceil((it.head ? headLift(it.r, it.head) + it.head * 1.15 : it.r * 1.15) + 2);
    const down = Math.ceil(it.r * 1.15 + 2);
    const look = it.head ? Math.round(Math.max(-1, Math.min(1, (mouse.x - it.x) / 160)) * 10) / 10 : 0;
    const dpr = host.dpr();
    const o = host.origin();
    it.canvas.style.display = '';
    it.canvas.style.transform = `translate(${it.x - o.x - half}px, ${it.y - o.y - up}px)`;
    const turn = it.head ? 0 : Math.round(it.turn * 5) / 5;
    const key = `${it.r.toFixed(1)}|${it.head}|${look}|${turn}|${host.dark()}|${dpr}`;
    if (it.drawn === key) return;
    it.drawn = key;
    it.canvas.width = Math.round(half * 2 * dpr);
    it.canvas.height = Math.round((up + down) * dpr);
    it.canvas.style.width = `${half * 2}px`;
    it.canvas.style.height = `${up + down}px`;
    const g = it.canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (it.head) drawSnowman(g, half, up, it.r, it.head, look, host.dark());
    else drawBall(g, half, up, it.r, host.dark(), turn);
  };

  const remove = (it: Item) => {
    it.canvas.remove();
    const i = items.indexOf(it);
    if (i >= 0) items.splice(i, 1);
  };

  const add = (x: number, y: number): Item => {
    if (items.length >= MAX_ITEMS) remove(items[0]!);
    const canvas = document.createElement('canvas');
    canvas.className = 'season-ball';
    host.layer.appendChild(canvas);
    const it: Item = { x, y, r: BALL_MIN, vx: 0, vy: 0, canvas, snow: area(BALL_MIN), head: 0, rest: null, flying: false, turn: 0, drawn: '' };
    items.push(it);
    return it;
  };

  /** Комок или снеговик под мышью (верхний). */
  const itemAt = (x: number, y: number): Item | null => {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]!;
      if (Math.hypot(x - it.x, y - it.y) <= it.r + 4) return it;
      if (it.head && Math.hypot(x - it.x, y - (it.y - headLift(it.r, it.head))) <= it.head + 4) return it;
    }
    return null;
  };

  /** Блок, за снег которого можно ухватиться в этой точке. */
  const snowAt = (x: number, y: number): Perch | null => {
    for (const p of host.perches()) {
      if (!p.cap || x < p.left || x > p.left + p.width) continue;
      const h = p.cap.h[Math.floor((x - p.left) / COLUMN)] ?? 0;
      if (h > 2 && y >= p.top - h - 6 && y <= p.top + 6) return p;
    }
    return null;
  };

  const free = (e: PointerEvent): boolean => e.pointerType === 'mouse' && e.target instanceof Element && !e.target.closest(CONTROLS);

  /** Катящийся под мышью комок расталкивает остальные. */
  const shove = (by: Item, vx: number) => {
    for (const other of items) {
      if (other === by || other === grab?.item || Math.hypot(other.x - by.x, other.y - by.y) >= other.r + by.r) continue;
      const dir = Math.sign(other.x - by.x) || Math.sign(vx) || 1;
      other.x = by.x + dir * (other.r + by.r);
      other.vx = dir * Math.max(60, Math.min(PUSH_MAX, Math.abs(vx) * 1.15));
      other.rest = null;
      other.flying = true;
      fly();
    }
  };

  /** Комок катится по верху блока и набирает снег; за край блока его не держит ничто. */
  const roll = (it: Item, p: Perch, x: number, vx: number) => {
    it.turn += (x - it.x) / it.r;
    it.x = x;
    it.rest = { el: p.el, dx: x - p.left };
    if (p.cap && it.r < BALL_MAX) {
      const taken = carve(p.cap, x - p.left, it.r);
      if (taken > 0) {
        it.snow += taken;
        it.r = radiusOf(it.snow);
        host.changed(p.el);
      }
    }
    it.y = p.top - it.r + 1;
    shove(it, vx);
  };

  const perchUnder = (x: number, y: number): Perch | null =>
    host.perches().find((p) => x >= p.left && x <= p.left + p.width && y >= p.top - LIFT && y <= p.top + 24) ?? null;

  const settle = (it: Item) => {
    it.flying = false;
    it.vx = 0;
    it.vy = 0;
    const p = host.perches().find((q) => Math.abs(q.top + 1 - (it.y + it.r)) < 2 && it.x >= q.left && it.x <= q.left + q.width);
    it.rest = p ? { el: p.el, dx: it.x - p.left } : null;
  };

  /** Летящий комок встретил лежащий сверху — получается снеговик. */
  const tryStack = (top: Item): boolean => {
    if (top.head) return false;
    for (const base of items) {
      if (base === top || base.head || base.flying || !base.rest) continue;
      const s = stackOn(top, base);
      if (!s) continue;
      base.y += base.r - s.body;
      base.r = s.body;
      base.head = s.head;
      base.snow += top.snow;
      remove(top);
      draw(base);
      host.puff(base.x - window.scrollX, base.y - base.r - window.scrollY, 8);
      return true;
    }
    return false;
  };

  const tick = (now: number) => {
    frame = 0;
    const dt = Math.min(0.033, (now - last) / 1000 || 0.016);
    last = now;
    const floors: Floor[] = host.perches().map((p) => ({ left: p.left, right: p.left + p.width, y: p.top + 1 }));
    for (const it of [...items]) {
      if (!it.flying || !items.includes(it)) continue;
      const impact = { vx: it.vx, vy: it.vy };
      const was = it.x;
      // скорость падения в конце этого шага: после удара о блок её уже не узнать
      const down = it.vy + 1400 * dt;
      const state = step(it, dt, floors);
      it.turn += (it.x - was) / it.r;
      if (state !== 'smash' && down > 0 && it.vy <= 0) {
        const fell = it.vy;
        it.vy = down;
        if (merge(it)) continue;
        it.vy = fell;
      }
      if (state === 'smash') {
        it.vy = down;
        if (merge(it)) continue;
        burst(it, impact);
        continue;
      }
      // сначала «положили сверху» (получается снеговик), и только потом обычное столкновение
      if (speed(it) <= HIT_SPEED && tryStack(it)) continue;
      if (bump(it)) continue;
      // улетел за край экрана или упал ниже всей страницы — растаял
      if (it.y - it.r > Math.max(document.documentElement.scrollHeight, window.scrollY + window.innerHeight) + 50 || it.x < -100 || it.x > window.innerWidth + 100) {
        remove(it);
        continue;
      }
      if (state === 'rest') settle(it);
      draw(it);
    }
    tickBursts(dt, floors);
    tickSinking(dt);
    if (!frame && (bursts.length > 0 || sinking.length > 0 || items.some((it) => it.flying))) frame = requestAnimationFrame(tick);
  };

  const fly = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  /** Комок или снеговик разваливается на куски; они оседают на блок и возвращают ему снег. */
  const burst = (it: Item, impact: { vx: number; vy: number } = { vx: 0, vy: 0 }) => {
    const parts = [{ x: it.x, y: it.y, r: it.r }];
    if (it.head) parts.push({ x: it.x, y: it.y - headLift(it.r, it.head), r: it.head });
    const canvas = document.createElement('canvas');
    canvas.className = 'season-ball';
    const dpr = host.dpr();
    canvas.width = BURST_W * dpr;
    canvas.height = BURST_H * dpr;
    canvas.style.width = `${BURST_W}px`;
    canvas.style.height = `${BURST_H}px`;
    const ox = it.x - BURST_W / 2;
    const oy = it.y - BURST_H * 0.7;
    const o = host.origin();
    canvas.style.transform = `translate(${ox - o.x}px, ${oy - o.y}px)`;
    host.layer.appendChild(canvas);
    bursts.push({ debris: makeDebris(parts, impact, Math.random), canvas, ox, oy });
    remove(it);
    fly();
  };

  /**
   * Движущийся комок встретил другой: на большой скорости разбиваются оба, иначе толкаются, и тот тоже приходит в движение.
   * true — `ball` разбился.
   */
  const bump = (ball: Item): boolean => {
    for (const other of items) {
      if (other === ball || other === grab?.item || other === sweep?.item) continue;
      const hit = Math.hypot(ball.vx - other.vx, ball.vy - other.vy) > HIT_SPEED;
      const head = other.head && Math.hypot(ball.x - other.x, ball.y - (other.y - headLift(other.r, other.head))) < ball.r + other.head;
      if (hit && (head || Math.hypot(ball.x - other.x, ball.y - other.y) < ball.r + other.r)) {
        const impact = { vx: ball.vx, vy: ball.vy };
        burst(other, impact);
        burst(ball, impact);
        return true;
      }
      if (!collide(ball, other)) continue;
      other.rest = null;
      other.flying = true;
    }
    return false;
  };

  /** Комок упал в сугроб: брызги, и он оседает, отдавая снег блоку. */
  const merge = (it: Item): boolean => {
    const p = host.perches().find((q) => it.x >= q.left && it.x <= q.left + q.width && Math.abs(q.top + 1 - (it.y + it.r)) < 3);
    const depth = p?.cap?.h[Math.floor((it.x - p.left) / COLUMN)] ?? 0;
    return !!p && sinkInto(it, p, depth);
  };
  const sinkInto = (it: Item, p: Perch, depth: number): boolean => {
    if (!merges(it.vy, depth)) return false;
    items.splice(items.indexOf(it), 1);
    sinking.push({ it, perch: p.el, r: it.r, done: 0 });
    host.puff(it.x - window.scrollX, it.y + it.r - window.scrollY - depth, Math.round(it.r / 2));
    return true;
  };

  const tickSinking = (dt: number) => {
    for (const s of [...sinking]) {
      const part = Math.min(dt / SINK_TIME, 1 - s.done);
      s.done += part;
      const p = host.perches().find((q) => q.el === s.perch);
      if (p?.cap) {
        heap(p.cap, s.it.x - p.left, area(s.r) * part);
        host.changed(p.el);
        // расплывается и уходит в снег
        s.it.r = s.r * (1 - 0.6 * s.done);
        s.it.y = p.top + 1 - s.it.r + s.r * 0.8 * s.done;
        s.it.canvas.style.opacity = String(1 - s.done);
        draw(s.it);
      }
      if (s.done >= 1 || !p) {
        s.it.canvas.remove();
        sinking.splice(sinking.indexOf(s), 1);
      }
    }
  };

  const tickBursts = (dt: number, floors: readonly Floor[]) => {
    for (const b of [...bursts]) {
      const alive = stepDebris(b.debris, dt, floors, (x, snow) => {
        const p = host.perches().find((q) => x >= q.left && x <= q.left + q.width && Math.abs(q.top - (b.oy + BURST_H * 0.7)) < 140);
        if (!p?.cap) return;
        heap(p.cap, x - p.left, snow);
        host.changed(p.el);
      });
      const g = b.canvas.getContext('2d');
      if (g) {
        const dpr = host.dpr();
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, BURST_W, BURST_H);
        drawDebris(g, b.debris.chunks, MELT, b.ox, b.oy, host.dark());
      }
      if (!alive) {
        b.canvas.remove();
        bursts.splice(bursts.indexOf(b), 1);
      }
    }
  };

  /** Мышь ушла со снега: комок остаётся лежать, совсем маленький — рассыпается обратно. */
  const endSweep = () => {
    const it = sweep?.item;
    const vx = sweep && performance.now() - sweep.at < 120 ? sweep.vx : 0;
    sweep = null;
    if (!it || !items.includes(it)) return;
    if (it.r >= KEEP) {
      // мышь ушла, а комок по инерции катится дальше — и с края падает
      it.vx = Math.max(-PUSH_MAX, Math.min(PUSH_MAX, vx));
      it.vy = 0;
      it.rest = null;
      it.flying = true;
      fly();
      return;
    }
    const p = host.perches().find((q) => q.el === it.rest?.el);
    if (p?.cap) {
      heap(p.cap, it.x - p.left, it.snow);
      host.changed(p.el);
    }
    remove(it);
  };

  /** Просто провели мышью по снегу — под ней скатывается комок. */
  const hover = (x: number, y: number) => {
    const under = itemAt(x, y);
    const p = sweep ? perchUnder(x, y) : snowAt(x, y);
    const now = performance.now();
    if (sweep && now > sweep.at) {
      sweep.vx = sweep.vx * 0.4 + ((x - sweep.x) / (now - sweep.at)) * 600;
      sweep.x = x;
      sweep.at = now;
    }
    if (!p || (sweep && p.el !== sweep.perch) || y < p.top - LIFT / 2) return endSweep();
    sweep ??= { perch: p.el, from: x, item: under && !under.head && under.rest?.el === p.el ? under : null, x, at: now, vx: 0 };
    // снеговика под мышью толкаем
    if (under?.head && !sweep.item) {
      const dir = Math.sign(under.x - x) || 1;
      under.vx = dir * Math.max(80, Math.min(PUSH_MAX, Math.abs(sweep.vx)));
      under.rest = null;
      under.flying = true;
      return fly();
    }
    if (!sweep.item) {
      if (Math.abs(x - sweep.from) < SWEEP || under) return;
      sweep.item = add(x, p.top - BALL_MIN);
    }
    const it = sweep.item;
    if (!items.includes(it) || it.head) return endSweep();
    it.flying = false;
    roll(it, p, x, sweep.vx);
    draw(it);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const at = page(e);
    mouse = at;
    if (!grab || grab.id !== e.pointerId) {
      if (e.buttons === 0 && free(e)) hover(at.x, at.y);
      else endSweep();
      setCursor(free(e) && (itemAt(at.x, at.y) || snowAt(at.x, at.y)) ? 'grab' : '');
      for (const it of items) if (it.head) draw(it);
      return;
    }
    if (!grab.moved && Math.hypot(at.x - grab.sx, at.y - grab.sy) < 5) return;
    grab.moved = true;
    setCursor('grabbing');
    if (!grab.item) grab.item = add(grab.sx, grab.sy);
    const it = grab.item;
    // снеговика не таскают — только нажимают
    sweep = null;
    if (it.head) return;
    it.flying = false;
    it.rest = null;
    const p = perchUnder(at.x, at.y);
    const prev = grab.trail[grab.trail.length - 1]!;
    if (p) roll(it, p, at.x, ((at.x - prev.x) / Math.max(8, e.timeStamp - prev.t)) * 1000);
    else {
      it.x = at.x;
      it.y = at.y;
    }
    grab.perch = p;
    grab.trail.push({ ...at, t: e.timeStamp });
    if (grab.trail.length > 5) grab.trail.shift();
    draw(it);
  };

  const release = (e: PointerEvent): boolean => {
    const g = grab;
    if (!g || g.id !== e.pointerId) return false;
    grab = null;
    setCursor('');
    const it = g.item;
    if (!it) return false;
    if (it.head) {
      if (!g.moved) burst(it);
      return true;
    }
    if (!g.moved) return true;
    it.rest = null;
    // бросок: скорость мыши за последние мгновения
    const end = g.trail[g.trail.length - 1]!;
    // только самые свежие точки: замах перед паузой скорость не занижает
    const first = g.trail.find((q) => end.t - q.t <= 100)!;
    const span = (end.t - first.t) / 1000;
    const still = e.timeStamp - end.t > 90 || span <= 0;
    const limit = (v: number) => Math.max(-1600, Math.min(1600, v));
    it.vx = still ? 0 : limit((end.x - first.x) / span);
    it.vy = still ? 0 : limit((end.y - first.y) / span);
    it.flying = true;
    if (speed(it) > HIT_SPEED || !tryStack(it)) fly();
    return true;
  };

  const down = (e: PointerEvent): boolean => {
    if (e.button !== 0 || !free(e)) return false;
    const at = page(e);
    const item = itemAt(at.x, at.y);
    const perch = item ? null : snowAt(at.x, at.y);
    if (!item && !perch) return false;
    // иначе мышь начнёт выделять текст на странице
    e.preventDefault();
    sweep = null;
    if (item) item.flying = false;
    grab = { id: e.pointerId, item, perch, sx: at.x, sy: at.y, moved: false, trail: [{ ...at, t: e.timeStamp }] };
    setCursor('grabbing');
    return true;
  };

  const sync = (repaint = false) => {
    const perches = host.perches();
    for (const it of [...items]) {
      if (it.rest && grab?.item !== it) {
        const p = perches.find((q) => q.el === it.rest!.el);
        // блока больше нет на странице (открыли другую) — комок уходит вместе с ним
        if (!p) {
          remove(it);
          continue;
        }
        it.x = p.left + it.rest.dx;
        it.y = p.top + 1 - it.r;
      }
      if (repaint) it.drawn = '';
      draw(it);
    }
  };

  const onCancel = (e: PointerEvent) => {
    release(e);
  };
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointercancel', onCancel);

  return {
    down,
    up: release,
    sync,
    stop: () => {
      cancelAnimationFrame(frame);
      for (const b of bursts.splice(0)) b.canvas.remove();
      for (const s of sinking.splice(0)) s.it.canvas.remove();
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointercancel', onCancel);
      setCursor('');
      for (const it of [...items]) remove(it);
      grab = null;
    },
  };
}
