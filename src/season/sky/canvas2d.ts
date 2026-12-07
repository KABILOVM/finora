import { snowSprites, type SnowSprites } from '../sprites';
import { createSimSky, type MakeRenderer, type Renderer } from './sim';
import type { Sky, SkyCtx } from './types';

/**
 * «Живой» режим снега: физика каждый кадр (sim.ts), рисование — копирование готовых картинок на один полноэкранный холст Canvas 2D.
 * Разрешение холста — не выше 1,5 точки на пиксель: снег мелкий и движется, разницы не видно, а работы меньше.
 */

/** Во сколько раз частиц больше, чем ложится на блоки. */
const MULT = 4;

/** Блик кристалла: при повороте грань на миг ловит свет. */
const glint = (angle: number): number => 0.72 + 0.28 * Math.abs(Math.sin(3 * angle)) ** 8;

const canvas2dRenderer: MakeRenderer = (canvas, ctx) => {
  const g = canvas.getContext('2d');
  if (!g) return null;
  const season = ctx.season === 'blizzard' ? 'blizzard' : 'winter';
  let scale = 1;
  let w = ctx.w;
  let h = ctx.h;
  let dark = ctx.dark;
  let set: SnowSprites = snowSprites(season, dark, Math.min(ctx.dpr, 1.5));
  const r: Renderer = {
    kinds: () => set.flakes.map((s) => ({ weight: s.weight, boost: s.boost, turn: s.turn })),
    resize(nw, nh, dpr) {
      w = nw;
      h = nh;
      const next = Math.min(dpr, 1.5);
      if (next !== scale) {
        scale = next;
        set = snowSprites(season, dark, scale);
      }
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
    },
    theme(d) {
      dark = d;
      set = snowSprites(season, dark, scale);
    },
    draw(p, n) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < n; i++) {
        const kind = p.kind[i]!;
        const s = kind === 0 ? set.haze : kind === 2 ? set.bokeh : set.flakes[p.sprite[i]!];
        if (!s) continue;
        const y = p.y[i]!;
        if (y < -40 || y > h + 40) continue;
        const side = (s.half * 2 * p.size[i]!) / s.r;
        const a = p.angle[i]!;
        g.globalAlpha = s.turn ? p.alpha[i]! * glint(a) : p.alpha[i]!;
        if (s.turn || a !== 0) {
          const c = Math.cos(a) * scale;
          const sn = Math.sin(a) * scale;
          g.setTransform(c, sn, -sn, c, p.x[i]! * scale, y * scale);
        } else g.setTransform(scale, 0, 0, scale, p.x[i]! * scale, y * scale);
        g.drawImage(s.img, -side / 2, -side / 2, side, side);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
    },
    destroy() {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
  return r;
};

export function createLiveSky(ctx: SkyCtx): Sky {
  return createSimSky(ctx, canvas2dRenderer, MULT);
}
