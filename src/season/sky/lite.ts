import { particleCount, shiftClock } from '../pile';
import { glidePath, type GlidePoint } from '../glide';
import { bakePath, envFor, GUST_PERIOD, gustDrift, terminalVelocity, type PathPoint, type SnowEnv } from '../snow/physics';
import { isSnowSeason } from '../presets';
import { particleSprites, snowSprites, type Sprite } from '../sprites';
import type { Lander, Sky, SkyCtx } from './types';

/**
 * «Лёгкий» режим неба: каждая частица — маленькая картинка, которую двигает САМ браузер (Web Animations: путь задан заранее и
 * повторяется по кругу, движение идёт в потоке отрисовки). Нашего кода в каждом кадре нет, полноэкранного холста тоже: на слабом
 * телефоне без ускорения графики именно он стоил дороже всего.
 *
 * У снега путь не синусоида, а рассчитанная заранее физика (snow/physics.ts: предельная скорость, вихри, порхание), и он
 * пересчитывается после каждого круга — не повторяется. Общий порыв ветра сносит сразу весь план (дальний, средний, ближний) своей
 * бесконечной анимацией сдвига — все снежинки откликаются на порыв вместе, ближние сильнее. На блоки ложатся только хлопья среднего
 * плана; дальний — тусклый «туман» мелкого снега, ближний — несколько крупных размытых хлопьев у самого экрана (боке).
 *
 * Листья, лепестки и семечки летят по своей модели (glide.ts), капли дождя — по прямой. Глубина есть и у них (preset.depth): дальние
 * мелкие и тусклые, ближние крупные и не в фокусе.
 */

/** Откуда частица появляется и где исчезает: чуть выше и ниже экрана, px. */
const EDGE = 30;
/** Шаг ключевых кадров запечённого пути, с. */
const EVERY = 0.25;

/** Планы глубины снега: z — середина плана (0 — далеко, 1 — у экрана). */
const PLANES = [
  { name: 'far', z: 0.17 },
  { name: 'mid', z: 0.5 },
  { name: 'near', z: 0.83 },
] as const;
type PlaneName = (typeof PLANES)[number]['name'];

/** Падающая частица: картинка и её путь. Где она сейчас, считается по времени анимации — спрашивать страницу не нужно. */
interface Flake {
  id: number;
  el: HTMLCanvasElement;
  fall: Animation | null;
  /** Номер картинки в своём наборе (хлопья — sprites, у снега ещё туман и боке). */
  sprite: number;
  kind: 'flake' | 'haze' | 'bokeh';
  plane: PlaneName | null;
  lands: boolean;
  /** Сколько от прокрутки страницы частица повторяет (0…1): мелкие, дальние отстают от страницы — получается глубина. */
  k: number;
  size: number;
  half: number;
  alpha: number;
  /** Скорость падения, px/с (у запечённого пути — средняя по нему). */
  vy: number;
  /** Скорость падения этой частицы по пресету, без поправки на глубину. */
  pace: number;
  vx: number;
  x0: number;
  phase: number;
  angle: number;
  spin: number;
  /** Глубина 0…1 и сопротивление воздуха — для физики снега. */
  z: number;
  size01: number;
  /** Запечённый путь (снег, листья, лепестки, семечки); null — путь прямой (дождь). */
  path: PathPoint[] | null;
  time: number;
  startedAt: number;
  lastY: number;
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

export function createLiteSky(ctx: SkyCtx): Sky {
  const { host, preset, season } = ctx;
  let { w, h, dpr, dark } = ctx;
  const snow = isSnowSeason(season);
  const depth = preset.depth;
  const seed = Math.random() * 1000;
  let env: SnowEnv | null = snow ? envFor(season, h, seed) : null;
  let sprites: Sprite[] = [];
  let haze: Sprite | null = null;
  let bokeh: Sprite | null = null;
  let weights = 0;
  const flakes: Flake[] = [];
  let nextId = 0;

  /* ───────────── Планы глубины (только снег) ───────────── */

  const planes = new Map<PlaneName, { el: HTMLDivElement; anim: Animation | null; amp: number }>();
  /** Сдвиг плана порывом, px, в момент `t` с. */
  const driftPx = (amp: number, t: number): number => (env ? gustDrift(t, seed) * env.gustPx * amp : 0);
  const animatePlane = (p: { el: HTMLDivElement; anim: Animation | null; amp: number }) => {
    p.anim?.cancel();
    const frames: Keyframe[] = [];
    for (let t = 0; t <= GUST_PERIOD; t++) frames.push({ transform: `translate3d(${driftPx(p.amp, t).toFixed(1)}px, 0, 0)` });
    p.anim = p.el.animate(frames, { duration: GUST_PERIOD * 1000, easing: 'linear', iterations: Infinity });
  };
  if (snow) {
    for (const pl of PLANES) {
      const el = document.createElement('div');
      el.className = 'season-plane';
      host.appendChild(el);
      const p = { el, anim: null as Animation | null, amp: 0.4 + 0.6 * pl.z };
      planes.set(pl.name, p);
      animatePlane(p);
    }
  }
  /** Где сейчас план по горизонтали (сдвиг порывом), px: по часам его анимации, страницу не спрашиваем. */
  const planeShift = (name: PlaneName | null): number => {
    const p = name ? planes.get(name) : undefined;
    if (!p?.anim) return 0;
    const ms = Number(p.anim.currentTime ?? 0);
    return driftPx(p.amp, (ms / 1000) % GUST_PERIOD);
  };

  /* ───────────── Картинки ───────────── */

  const spriteOf = (f: Flake): Sprite | null | undefined => (snow && f.kind === 'haze' ? haze : snow && f.kind === 'bokeh' ? bokeh : sprites[f.sprite]);

  const rebuildSprites = () => {
    if (snow) {
      const set = snowSprites(season, dark, dpr);
      sprites = set.flakes;
      haze = set.haze;
      bokeh = set.bokeh;
    } else sprites = particleSprites(season, dark, dpr);
    weights = sprites.reduce((sum, s) => sum + s.weight, 0);
  };

  const pickSprite = (): number => {
    let t = Math.random() * weights;
    for (let i = 0; i < sprites.length; i++) {
      t -= sprites[i]!.weight;
      if (t <= 0) return i;
    }
    return 0;
  };

  /**
   * Положение, поворот и «кувыркание» частицы одной строкой transform. На частицу — ОДНА анимация: такую браузер целиком ведёт в
   * потоке отрисовки. Две анимации на одном элементе (путь и отдельно вращение) он туда не отдаёт и пересчитывает страницу каждый кадр.
   */
  const pose = (x: number, y: number, half: number, angle: number, flip: number): string =>
    `translate3d(${(x - half).toFixed(1)}px, ${(y - half).toFixed(1)}px, 0) rotate(${angle.toFixed(2)}rad) scaleY(${flip.toFixed(2)})`;
  /** То же для листа и лепестка: они наклоняются к зрителю вокруг двух осей. */
  const pose3d = (p: GlidePoint, half: number): string =>
    `translate3d(${(p.x - half).toFixed(1)}px, ${(p.y - half).toFixed(1)}px, 0) rotate(${p.roll.toFixed(2)}rad) rotateX(${p.pitch.toFixed(2)}rad) rotateY(${p.yaw.toFixed(2)}rad)`;

  /** Рисует картинку частицы в её холст (при создании и при смене темы). */
  const paintFlake = (f: Flake) => {
    const s = spriteOf(f);
    if (!s) return;
    const side = (s.half * 2 * f.size) / s.r;
    f.half = side / 2;
    // ближние не в фокусе: мелкий холст, растянутый до большого размера, браузер сглаживает — выходит размытие без фильтров
    const px = !snow && f.kind === 'bokeh' ? Math.min(side * dpr, preset.along ? 30 : 22) : side * dpr;
    f.el.width = Math.max(1, Math.round(px));
    f.el.height = f.el.width;
    f.el.style.width = `${side}px`;
    f.el.style.height = `${side}px`;
    f.el.style.opacity = String(f.alpha);
    f.el.getContext('2d')?.drawImage(s.img, 0, 0, f.el.width, f.el.height);
  };

  /* ───────────── Путь ───────────── */

  const xOf = (f: Flake, t: number): number => {
    const p = f.path;
    if (!p) return f.x0 + f.vx * t;
    const [a, b, k] = segment(p, t);
    return a.x + (b.x - a.x) * k;
  };
  const yOf = (f: Flake, t: number): number => {
    const p = f.path;
    if (!p) return -EDGE + (h + EDGE * 2) * (t / f.time);
    const [a, b, k] = segment(p, t);
    return a.y + (b.y - a.y) * k;
  };
  /** Сколько секунд частица летит от верхнего края (путь повторяется по кругу). Считается по часам, анимацию не спрашиваем. */
  const clock = (f: Flake): number => (Math.max(0, performance.now() - f.startedAt) / 1000) % f.time;

  /** Блик кристалла: при повороте грань на миг ловит свет. */
  const glint = (angle: number): number => 0.72 + 0.28 * Math.abs(Math.sin(3 * angle)) ** 8;

  /**
   * Запускает частицу по новому пути сверху вниз; путь потом повторяется сам, без нашего кода (у снега — до следующей проверки, а
   * там пересчитывается). `anywhere` — с случайного места пути (при запуске и возврате на вкладку), иначе с самого верха.
   */
  const fall = (f: Flake, anywhere: boolean) => {
    f.phase = Math.random() * Math.PI * 2;
    const frames: Keyframe[] = [];
    const s = spriteOf(f);
    if (snow && env) {
      // в любом месте по ширине — середина пути: ветер сносит вбок, без этого экран заполнялся бы неравномерно. Поля по бокам — под порыв
      const margin = 40 + env.gustPx * 1.8;
      const tau = 0.35 + 0.5 * (1 - f.size01);
      const drift = env.wind * ((h + EDGE * 2) / terminalVelocity(f.size01, env.vy));
      f.path = bakePath(
        { x: rand(-margin, w + margin) - drift / 2, y: -EDGE, vx: env.wind, vy: 0, size01: f.size01, z: f.z, tau, phase: f.phase },
        { ...env, gustPx: 0, vy: [env.vy[0] * speedOf(f), env.vy[1] * speedOf(f)] },
        -EDGE,
        h + EDGE,
        Math.random() * GUST_PERIOD,
      );
      const last = f.path[f.path.length - 1]!;
      f.time = Math.max(0.5, last.t);
      f.vy = (last.y - f.path[0]!.y) / f.time;
      const shine = s?.turn === true;
      for (const p of f.path) {
        const angle = f.angle + f.spin * p.t;
        const frame: Keyframe = { transform: pose(p.x, p.y, f.half, angle, 1) };
        if (shine) frame.opacity = f.alpha * glint(angle);
        frames.push(frame);
      }
    } else if (preset.glide) {
      const vy = f.pace * speedOf(f);
      f.vx = rand(preset.vx[0], preset.vx[1]);
      const path = glidePath(
        preset.glide,
        { x: rand(-40, w + 40) - (f.vx * (h + EDGE * 2)) / vy / 2, vy, wind: f.vx, sway: preset.sway * (0.6 + 0.8 * Math.random()), spin: f.spin, roll: f.angle, phase: f.phase },
        -EDGE,
        h + EDGE,
        Math.random() * GUST_PERIOD,
        seed,
      );
      f.path = path;
      const last = path[path.length - 1]!;
      f.time = Math.max(0.5, last.t);
      f.vy = (last.y - path[0]!.y) / f.time;
      for (const p of path) frames.push({ transform: pose3d(p, f.half) });
    } else {
      f.vx = rand(preset.vx[0], preset.vx[1]) * speedOf(f);
      f.vy = f.pace * speedOf(f);
      f.time = (h + EDGE * 2) / f.vy;
      f.x0 = rand(-40, w + 40) - (f.vx * f.time) / 2;
      // капля вытянута по ходу полёта; летит по прямой: двух точек пути хватает
      f.angle = Math.atan2(f.vy, f.vx);
      for (const t of [0, f.time]) frames.push({ transform: pose(xOf(f, t), yOf(f, t), f.half, f.angle, 1) });
    }
    const offset = anywhere ? Math.random() * f.time * 1000 : 0;
    f.fall?.cancel();
    const anim = f.el.animate(frames, { duration: f.time * 1000, easing: 'linear', iterations: Infinity });
    // время ставим сами (а не через delay): так его можно сдвигать вместе со скроллом, см. scroll
    anim.currentTime = offset;
    f.fall = anim;
    f.startedAt = performance.now() - offset;
    f.lastY = yOf(f, clock(f));
  };

  /** Во сколько раз эта частица падает быстрее обычной: дальние медленнее, у самого экрана — быстрее. */
  const speedOf = (f: Flake): number => (f.kind === 'haze' ? 0.55 : f.kind === 'bokeh' ? 1.7 : 1);

  const addFlake = (kind: Flake['kind'], plane: PlaneName | null) => {
    const el = document.createElement('canvas');
    el.className = 'season-flake';
    (plane ? planes.get(plane)!.el : host).appendChild(el);
    const near = Math.random();
    const sprite = kind === 'flake' || !snow ? pickSprite() : 0;
    const boost = kind === 'flake' ? (sprites[sprite]?.boost ?? 1) : 1;
    // у снега дальние и ближние — свои картинки (туман и боке), у остального — те же, только мельче и крупнее
    const own = (preset.size[0] + (preset.size[1] - preset.size[0]) * near) * boost;
    const size = snow ? (kind === 'haze' ? rand(0.6, 1.1) : kind === 'bokeh' ? rand(12, 22) : own) : own * (kind === 'haze' ? 0.5 : kind === 'bokeh' ? 2.6 : 1);
    const pace = preset.vy[0] + (preset.vy[1] - preset.vy[0]) * (near * 0.7 + Math.random() * 0.3);
    const far = snow ? rand(0.35, 0.6) : rand(0.3, 0.5);
    const f: Flake = {
      id: nextId++,
      el,
      fall: null,
      sprite,
      kind,
      plane,
      lands: kind === 'flake',
      k: kind === 'haze' ? 0.2 : kind === 'bokeh' ? 1 : 0.3 + 0.6 * near,
      size,
      half: 0,
      // крупные ближе к зрителю: падают быстрее и видны ярче
      alpha: kind === 'haze' ? far : kind === 'bokeh' ? (snow ? rand(0.45, 0.75) : preset.along ? 0.2 : 0.5) : preset.alpha[0] + (preset.alpha[1] - preset.alpha[0]) * (near * 0.6 + Math.random() * 0.4),
      vy: pace,
      pace,
      vx: 0,
      x0: 0,
      phase: 0,
      // семечко висит зонтиком вверх, остальное повёрнуто как попало
      angle: preset.glide === 'seed' ? 0 : Math.random() * Math.PI * 2,
      spin: (kind === 'flake' || !snow) && sprites[sprite]?.turn ? rand(-preset.spin, preset.spin) * Math.PI * 2 * (snow ? 4 : 1) : 0,
      z: kind === 'haze' ? 0.1 : kind === 'bokeh' ? 0.95 : 0.35 + 0.3 * near,
      size01: kind === 'flake' ? near : 0.5,
      path: null,
      time: 1,
      startedAt: 0,
      lastY: -EDGE,
    };
    paintFlake(f);
    flakes.push(f);
    fall(f, true);
  };

  const removeFlake = (f: Flake) => {
    f.fall?.cancel();
    f.el.remove();
  };

  /** Сколько частиц каждого рода нужно на этот экран. */
  const wanted = (): Record<Flake['kind'], number> => {
    const n = particleCount(preset.count, w, h);
    if (!snow) return { flake: n, haze: Math.round(n * (depth?.far ?? 0)), bokeh: Math.round(n * (depth?.near ?? 0)) };
    return { flake: n, haze: haze ? Math.round(n * 0.6) : 0, bokeh: bokeh ? Math.max(3, Math.min(6, Math.round((w * h) / 110_000))) : 0 };
  };

  const fit = () => {
    const want = wanted();
    for (const kind of ['flake', 'haze', 'bokeh'] as const) {
      const mine = flakes.filter((f) => f.kind === kind);
      for (let i = mine.length; i < want[kind]; i++) addFlake(kind, snow ? (kind === 'haze' ? 'far' : kind === 'bokeh' ? 'near' : 'mid') : null);
      for (let i = want[kind]; i < mine.length; i++) {
        removeFlake(mine[i]!);
        flakes.splice(flakes.indexOf(mine[i]!), 1);
      }
    }
  };

  rebuildSprites();
  fit();

  const landing: Lander[] = [];

  return {
    resize(nw, nh, ndpr) {
      const repaint = ndpr !== dpr;
      w = nw;
      h = nh;
      dpr = ndpr;
      if (snow) env = envFor(season, h, seed);
      if (repaint) {
        rebuildSprites();
        for (const f of flakes) paintFlake(f);
      }
      fit();
      for (const f of flakes) fall(f, true);
    },
    theme(nd) {
      dark = nd;
      rebuildSprites();
      for (const f of flakes) paintFlake(f);
    },
    scroll(dy) {
      if (Math.abs(dy) > h) return; // прыжок (ссылка-якорь, «наверх»): частицы не дёргаем
      const now = performance.now();
      for (const f of flakes) {
        const cur = shiftClock(now - f.startedAt, f.time * 1000, dy, f.k, f.vy);
        f.startedAt = now - cur;
        if (f.fall) f.fall.currentTime = cur;
        f.lastY = yOf(f, cur / 1000);
      }
    },
    landers() {
      landing.length = 0;
      for (const f of flakes) {
        let t = clock(f);
        let y = yOf(f, t);
        let before = f.lastY;
        f.lastY = y;
        // y меньше прежнего — частица долетела до низа и начала путь заново. Рассчитанный путь пересчитывается, чтобы не повторяться;
        // в этот раз она лечь не может (before = y), но в списке остаётся
        if (f.path && y < before - 1) {
          fall(f, false);
          t = clock(f);
          y = yOf(f, t);
          before = y;
        }
        if (!f.lands) continue;
        landing.push({ id: f.id, x: xOf(f, t) + planeShift(f.plane), y, before, size: f.size, sprite: f.sprite });
      }
      return landing;
    },
    respawn(id) {
      const f = flakes.find((x) => x.id === id);
      if (f) fall(f, false);
    },
    pause() {
      /* браузер сам не двигает анимации скрытой вкладки */
    },
    resume() {
      // пока вкладка была скрыта, все частицы долетели до низа: раскидываем заново, чтобы не пошли одной волной
      for (const f of flakes) fall(f, true);
    },
    stop() {
      for (const f of flakes) removeFlake(f);
      flakes.length = 0;
      for (const p of planes.values()) {
        p.anim?.cancel();
        p.el.remove();
      }
      planes.clear();
    },
  };
}

/** Отрезок запечённого пути, на котором момент `t`, и доля внутри него. Точки идут через равные 0,25 с, кроме последней. */
function segment(p: PathPoint[], t: number): [PathPoint, PathPoint, number] {
  if (p.length < 2) return [p[0]!, p[0]!, 0];
  let i = Math.min(p.length - 2, Math.max(0, Math.floor(t / EVERY)));
  while (i > 0 && p[i]!.t > t) i--;
  while (i < p.length - 2 && p[i + 1]!.t < t) i++;
  const a = p[i]!;
  const b = p[i + 1]!;
  const span = b.t - a.t;
  return [a, b, span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 0];
}
