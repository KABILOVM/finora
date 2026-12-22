import { particleCount } from '../pile';
import { envFor, step, terminalVelocity, type Body, type SnowEnv } from '../snow/physics';
import { FrameGuard } from '../snow/tier';
import { isSnowSeason } from '../presets';
import type { SnowSeason } from '../season';
import type { Lander, Sky, SkyCtx } from './types';

/**
 * Небо, которое считается каждый кадр: общее для «Живого» (Canvas 2D) и «Кино» (WebGL) — физика одна (snow/physics.ts), рисование
 * разное (Renderer). Частиц больше, чем в «Лёгком», но на блоки ложится столько же, сколько там: сугробы растут так же.
 *
 * Бережёт телефон: кадры — не чаще fps (в «Авто» 30), скрытая вкладка ничего не считает, а если кадры устойчиво не успевают
 * (FrameGuard) — небо просит движок понизить режим.
 */

/** Частицы в типизированных массивах: по индексу. kind: 0 — дальний «туман», 1 — хлопье, 2 — боке у самого экрана. */
export interface Particles {
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  /** Радиус, px. */
  size: Float32Array;
  size01: Float32Array;
  z: Float32Array;
  tau: Float32Array;
  phase: Float32Array;
  alpha: Float32Array;
  angle: Float32Array;
  spin: Float32Array;
  kind: Uint8Array;
  sprite: Uint8Array;
  lands: Uint8Array;
  prevY: Float32Array;
}

/** Вид хлопья у рисования: как часто встречается, во сколько раз крупнее, вращается ли. */
export interface FlakeKind {
  weight: number;
  boost: number;
  turn: boolean;
}

export interface Renderer {
  kinds(): readonly FlakeKind[];
  resize(w: number, h: number, dpr: number): void;
  /** Рисует первые n частиц; порядок — от дальних к ближним. */
  draw(p: Particles, n: number, dt: number): void;
  theme(dark: boolean): void;
  destroy(): void;
  /** Рисование потеряно (WebGL отобрали): небо просит понизить режим. */
  onLost?: () => void;
}

export type MakeRenderer = (canvas: HTMLCanvasElement, ctx: SkyCtx) => Renderer | null;

const EDGE = 30;
/** Изменение высоты не больше этого — адресная строка телефона, а не новый экран (как в engine.ts). */
const MINOR_RESIZE = 120;
/** Радиус, в котором движение пальца толкает воздух, px, и доля скорости пальца, которая передаётся хлопьям. */
const PUSH_RADIUS = 90;
const PUSH_SHARE = 0.35;
const PUSH_MAX = 1500;

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

function alloc(n: number): Particles {
  const f = () => new Float32Array(n);
  const u = () => new Uint8Array(n);
  return { x: f(), y: f(), vx: f(), vy: f(), size: f(), size01: f(), z: f(), tau: f(), phase: f(), alpha: f(), angle: f(), spin: f(), kind: u(), sprite: u(), lands: u(), prevY: f() };
}

/**
 * Небо с физикой каждый кадр. `make` создаёт рисование на холсте (null — нечем рисовать: небо попросит понизить режим); `mult` — во
 * сколько раз частиц больше, чем ложится на блоки.
 */
export function createSimSky(ctx: SkyCtx, make: MakeRenderer, mult: number): Sky {
  const { host, preset } = ctx;
  let { w, h, dpr } = ctx;
  const season: SnowSeason = isSnowSeason(ctx.season) ? ctx.season : 'winter';
  const seed = Math.random() * 1000;
  let env: SnowEnv = envFor(season, h, seed);
  const canvas = document.createElement('canvas');
  canvas.className = 'season-canvas';
  host.appendChild(canvas);

  let p = alloc(0);
  let n = 0;
  let landN = 0;
  const landing: Lander[] = [];
  let frame = 0;
  let running = false;
  let lastStep = 0;
  let lastDraw = 0;
  let t = Math.random() * 100;
  /** Что уже сообщили движку: «не успевает» в ручном режиме он пропускает, но потеря контекста после него всё равно должна дойти. */
  const told = { slow: false, lost: false };
  const guard = new FrameGuard(ctx.fps);
  const body: Body = { x: 0, y: 0, vx: 0, vy: 0, size01: 0, z: 0, tau: 0, phase: 0 };

  const sky: Sky = {
    resize,
    theme: (d) => renderer?.theme(d),
    scroll(dy) {
      if (Math.abs(dy) > h) return;
      // страница уехала — снег вместе с ней, дальний меньше (параллакс, как в «Лёгком»)
      for (let i = 0; i < n; i++) {
        const k = (0.3 + 0.6 * p.z[i]!) * dy;
        p.y[i] = p.y[i]! - k;
        p.prevY[i] = p.prevY[i]! - k;
      }
    },
    landers() {
      landing.length = 0;
      for (let i = 0; i < n; i++) {
        if (!p.lands[i]) continue;
        landing.push({ id: i, x: p.x[i]!, y: p.y[i]!, before: p.prevY[i]!, size: p.size[i]!, sprite: p.sprite[i]! });
        p.prevY[i] = p.y[i]!;
      }
      return landing;
    },
    respawn: (id) => {
      if (id >= 0 && id < n) spawn(id, false);
    },
    pause,
    resume,
    stop,
  };

  const demote = (reason: 'slow' | 'lost') => {
    if (told[reason]) return;
    told[reason] = true;
    sky.onDemote?.(reason);
  };

  const renderer = make(canvas, ctx);
  if (renderer) renderer.onLost = () => demote('lost');
  const kinds = renderer?.kinds() ?? [{ weight: 1, boost: 1, turn: false }];
  const weights = kinds.reduce((s, k) => s + k.weight, 0);
  const pick = (): number => {
    let r = Math.random() * weights;
    for (let i = 0; i < kinds.length; i++) {
      r -= kinds[i]!.weight;
      if (r <= 0) return i;
    }
    return 0;
  };

  const margin = (): number => 40 + env.gustPx * 1.5;

  /** Частица i — заново: `anywhere` — в любом месте экрана (при запуске), иначе чуть выше верхнего края. */
  function spawn(i: number, anywhere: boolean): void {
    const kind = p.kind[i]!;
    const depth = Math.random();
    const sprite = kind === 1 ? pick() : 0;
    p.sprite[i] = sprite;
    p.size01[i] = kind === 1 ? depth : 0.5;
    p.z[i] = kind === 0 ? rand(0.02, 0.25) : kind === 2 ? rand(0.9, 1) : 0.3 + 0.4 * depth;
    p.size[i] = kind === 0 ? rand(0.6, 1.1) : kind === 2 ? rand(12, 22) : (preset.size[0] + (preset.size[1] - preset.size[0]) * depth) * kinds[sprite]!.boost;
    p.alpha[i] = kind === 0 ? rand(0.3, 0.55) : kind === 2 ? rand(0.4, 0.7) : preset.alpha[0] + (preset.alpha[1] - preset.alpha[0]) * (depth * 0.6 + Math.random() * 0.4);
    p.tau[i] = kind === 2 ? 0.25 : 0.35 + 0.5 * (1 - p.size01[i]!);
    p.phase[i] = Math.random() * Math.PI * 2;
    p.angle[i] = Math.random() * Math.PI * 2;
    p.spin[i] = kinds[sprite]!.turn && kind === 1 ? rand(-1, 1) * Math.PI * 0.6 : 0;
    const m = margin();
    p.x[i] = rand(-m, w + m);
    p.y[i] = anywhere ? rand(-EDGE, h + EDGE) : -EDGE - rand(0, 40);
    p.vx[i] = env.wind;
    p.vy[i] = terminalVelocity(p.size01[i]!, env.vy) * speed(kind);
    p.prevY[i] = p.y[i]!;
  }

  /** Туман падает медленнее, боке у экрана — быстрее (кажется ближе). */
  const speed = (kind: number): number => (kind === 0 ? 0.55 : kind === 2 ? 1.7 : 1);

  function fill(): void {
    landN = particleCount(preset.count, w, h);
    const total = Math.round(landN * mult);
    const bokeh = Math.max(3, Math.min(6, Math.round((w * h) / 110_000)));
    const haze = Math.round((total - landN - bokeh) * 0.45);
    n = Math.max(landN + bokeh, total);
    p = alloc(n);
    // порядок — от дальних к ближним: так и рисуется
    let i = 0;
    for (let k = 0; k < haze; k++, i++) p.kind[i] = 0;
    for (let k = 0; k < landN; k++, i++) {
      p.kind[i] = 1;
      p.lands[i] = 1;
    }
    for (; i < n - bokeh; i++) p.kind[i] = 1;
    for (; i < n; i++) p.kind[i] = 2;
    for (let j = 0; j < n; j++) spawn(j, true);
  }

  function resize(nw: number, nh: number, ndpr: number): void {
    // телефон прячет и показывает адресную строку — высота чуть меняется: холст подгоняем, а снег не перезапускаем
    const minor = n > 0 && nw === w && ndpr === dpr && Math.abs(nh - h) <= MINOR_RESIZE;
    w = nw;
    h = nh;
    dpr = ndpr;
    env = envFor(season, h, seed);
    renderer?.resize(w, h, dpr);
    if (!minor) fill();
  }

  const along = preset.along;
  /** Условия для тумана и боке: та же погода, другая скорость падения. Один объект на всё время — без выделений памяти в кадре. */
  const vt: [number, number] = [0, 0];
  const scaled: SnowEnv = { ...env, vy: vt };

  function advance(dt: number): void {
    t += dt;
    const m = margin();
    for (let i = 0; i < n; i++) {
      const s = speed(p.kind[i]!);
      body.x = p.x[i]!;
      body.y = p.y[i]!;
      body.vx = p.vx[i]!;
      body.vy = p.vy[i]!;
      body.size01 = p.size01[i]!;
      body.z = p.z[i]!;
      body.tau = p.tau[i]!;
      body.phase = p.phase[i]!;
      if (s === 1) step(body, dt, t, env);
      else {
        Object.assign(scaled, env);
        scaled.vy = vt;
        vt[0] = env.vy[0] * s;
        vt[1] = env.vy[1] * s;
        step(body, dt, t, scaled);
      }
      p.x[i] = body.x;
      p.y[i] = body.y;
      p.vx[i] = body.vx;
      p.vy[i] = body.vy;
      p.angle[i] = along && !kinds[p.sprite[i]!]!.turn && p.kind[i] === 1 ? Math.atan2(body.vy, body.vx) : p.angle[i]! + p.spin[i]! * dt;
      if (body.y > h + EDGE || body.x < -m - 60 || body.x > w + m + 60) spawn(i, false);
    }
  }

  function loop(now: number): void {
    frame = 0;
    if (!running) return;
    frame = requestAnimationFrame(loop);
    // не чаще fps: лишний кадр пропускаем целиком (и счёт, и рисование)
    // время кадров копится, а не сбрасывается на «сейчас»: иначе на экране 75 или 90 Гц 60 кадров/с округлились бы вниз до 37 или 45
    const interval = 1000 / ctx.fps;
    if (now - lastDraw < interval - 2) return;
    const dt = Math.min(0.05, Math.max(0, (now - lastStep) / 1000));
    lastStep = now;
    lastDraw = Math.max(lastDraw + interval, now - interval);
    advance(dt);
    renderer?.draw(p, n, dt);
    if (guard.frame(now)) demote('slow');
  }

  /* Движение пальца или мыши толкает воздух. Прокрутку не ловим: тогда браузер шлёт pointercancel, и след обрывается. */
  let trail: { x: number; y: number; at: number } | null = null;
  const onMove = (e: PointerEvent) => {
    const at = performance.now();
    const prev = trail;
    trail = { x: e.clientX, y: e.clientY, at };
    if (!prev || at <= prev.at || at - prev.at > 100) return;
    const sec = (at - prev.at) / 1000;
    let pvx = (e.clientX - prev.x) / sec;
    let pvy = (e.clientY - prev.y) / sec;
    const sp = Math.hypot(pvx, pvy);
    if (sp > PUSH_MAX) {
      pvx *= PUSH_MAX / sp;
      pvy *= PUSH_MAX / sp;
    }
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(p.x[i]! - e.clientX, p.y[i]! - e.clientY);
      if (d >= PUSH_RADIUS) continue;
      const f = PUSH_SHARE * (1 - d / PUSH_RADIUS);
      p.vx[i] = p.vx[i]! + pvx * f;
      p.vy[i] = p.vy[i]! + pvy * f;
    }
  };
  const onCancel = () => (trail = null);

  function resume(): void {
    if (running || !renderer) return;
    running = true;
    const now = performance.now();
    lastStep = now;
    lastDraw = 0;
    guard.reset(now);
    frame = requestAnimationFrame(loop);
  }

  function pause(): void {
    running = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }

  function stop(): void {
    pause();
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointercancel', onCancel);
    document.removeEventListener('pointerup', onCancel);
    renderer?.destroy();
    canvas.remove();
  }

  if (!renderer) {
    canvas.remove();
    // движок подписывается на onDemote сразу после создания неба — сообщаем чуть позже
    queueMicrotask(() => demote('lost'));
    return sky;
  }

  resize(w, h, dpr);
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointercancel', onCancel, { passive: true });
  document.addEventListener('pointerup', onCancel, { passive: true });
  resume();
  return sky;
}
