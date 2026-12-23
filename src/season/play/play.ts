/**
 * Игра со снегом на компьютере: мышью зачерпнуть из сугроба на карточке, скатать комок, бросить, положить один на другой — выйдет
 * снеговик; нажатие на него рассыпает снег обратно. Комки живут в том же слое, что и сугробы, и прокручиваются вместе со страницей.
 * Правила — rules.ts, рисунки — draw.ts. Движок снега (engine.ts) сообщает сюда о нажатиях и даёт блоки.
 */
import type { Cap } from '../pile';
import { COLUMN } from '../pile';
import { drawBall, drawSnowman, headLift } from './draw';
import { area, BALL_MIN, carve, heap, radiusOf, stackOn, step, type Body, type Floor } from './rules';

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
  flying: boolean;
  drawn: string;
}

const MAX_ITEMS = 8;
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
    it.canvas.style.transform = `translate(${it.x - o.x - half}px, ${it.y - o.y - up}px)`;
    const key = `${it.r.toFixed(1)}|${it.head}|${look}|${host.dark()}|${dpr}`;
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
    else drawBall(g, half, up, it.r, host.dark());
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
    const it: Item = { x, y, r: BALL_MIN, vx: 0, vy: 0, canvas, snow: area(BALL_MIN), head: 0, rest: null, flying: false, drawn: '' };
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

  /** Комок катится по верху блока и набирает снег. */
  const roll = (it: Item, p: Perch, x: number) => {
    const nx = Math.max(p.left + it.r * 0.5, Math.min(p.left + p.width - it.r * 0.5, x));
    it.x = nx;
    if (p.cap) {
      const taken = carve(p.cap, nx - p.left, it.r);
      if (taken > 0) {
        it.snow += taken;
        it.r = radiusOf(it.snow);
        host.changed(p.el);
      }
    }
    it.y = p.top - it.r + 1;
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
      if (!it.flying) continue;
      const still = step(it, dt, floors);
      if (tryStack(it)) continue;
      // улетел за край страницы или ниже экрана — растаял
      if (it.y - it.r > window.scrollY + window.innerHeight + 200 || it.x < -100 || it.x > window.innerWidth + 100) {
        remove(it);
        continue;
      }
      if (still) settle(it);
      draw(it);
    }
    if (items.some((it) => it.flying)) frame = requestAnimationFrame(tick);
  };

  const fly = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  /** Снеговик рассыпается: снег возвращается на блок. */
  const burst = (it: Item) => {
    const p = host.perches().find((q) => q.el === it.rest?.el);
    if (p?.cap) {
      heap(p.cap, it.x - p.left, it.snow);
      host.changed(p.el);
    }
    host.puff(it.x - window.scrollX, it.y - it.r - window.scrollY, 36);
    remove(it);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const at = page(e);
    mouse = at;
    if (!grab || grab.id !== e.pointerId) {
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
    if (it.head) return;
    it.flying = false;
    it.rest = null;
    const p = perchUnder(at.x, at.y);
    if (p) roll(it, p, at.x);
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
    // бросок: скорость мыши за последние мгновения
    const first = g.trail[0]!;
    const end = g.trail[g.trail.length - 1]!;
    const span = (end.t - first.t) / 1000;
    const still = e.timeStamp - end.t > 90 || span <= 0;
    const limit = (v: number) => Math.max(-1600, Math.min(1600, v));
    it.vx = still ? 0 : limit((end.x - first.x) / span);
    it.vy = still ? 0 : limit((end.y - first.y) / span);
    it.flying = true;
    if (!tryStack(it)) fly();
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
        // блока больше нет (открыли другую страницу) — комок уходит вместе с ним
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
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointercancel', onCancel);
      setCursor('');
      for (const it of [...items]) remove(it);
      grab = null;
    },
  };
}
