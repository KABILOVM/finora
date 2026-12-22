import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon';
import { useModal } from '@/components/useModal';
import { endSalute, greetedYear, type Salute } from '../salute';
import { mulberry32 } from '../snow/physics';
import { brightness, FLASH_LIFE, launch, makeShow, program, PUFF_LIFE, quiet, step, type Launch, type Show } from './show';

/** Небо, запущенное кнопкой, закрывается само, если после последнего залпа столько секунд ничего не нажимали. */
const IDLE = 9;

/** Точки букв «2027»: надпись рисуется на маленьком холсте, а искры встают туда, где есть чернила. */
function letters(text: string, width: number): [number, number][] {
  const c = document.createElement('canvas');
  const size = 60;
  c.width = 190;
  c.height = 70;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return [];
  g.font = `800 ${size}px Onest, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2);
  const { data } = g.getImageData(0, 0, c.width, c.height);
  const k = width / 150;
  const out: [number, number][] = [];
  for (let y = 1; y < c.height; y += 4) for (let x = 1; x < c.width; x += 4) if (data[(y * c.width + x) * 4 + 3]! > 120) out.push([(x - c.width / 2) * k, (y - c.height / 2) * k]);
  return out;
}

/** Круглое мягкое пятно цвета: свечение искры, вспышка и дым. Одно на цвет. */
function makeGlow() {
  const made = new Map<string, HTMLCanvasElement>();
  return (color: string): HTMLCanvasElement => {
    let c = made.get(color);
    if (!c) {
      c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, `rgb(${color} / 0.9)`);
        grad.addColorStop(0.25, `rgb(${color} / 0.36)`);
        grad.addColorStop(1, `rgb(${color} / 0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
      }
      made.set(color, c);
    }
    return c;
  };
}

function draw(g: CanvasRenderingContext2D, s: Show, glow: (color: string) => HTMLCanvasElement): void {
  g.clearRect(0, 0, s.w, s.h);
  g.globalCompositeOperation = 'lighter';
  const blob = (color: string, x: number, y: number, r: number, alpha: number) => {
    g.globalAlpha = alpha;
    g.drawImage(glow(color), x - r, y - r, r * 2, r * 2);
  };
  // дым подсвечен цветом своего разрыва, а отсвет вспышки ложится на небо
  for (const p of s.smoke) blob(p.color, p.x, p.y, p.r, 0.1 * (1 - p.age / PUFF_LIFE));
  for (const f of s.flashes) {
    const k = (1 - f.age / FLASH_LIFE) ** 2;
    blob(f.color, f.x, f.y, Math.max(s.w, s.h) * 0.55 * f.power, 0.28 * k);
    blob('255 255 255', f.x, f.y, 70 * f.power, k);
  }
  g.lineCap = 'round';
  for (const r of s.rockets) blob('255 214 150', r.x, r.y, 9, 0.9);
  for (const p of s.sparks) {
    const a = brightness(p, Math.random);
    blob(p.color, p.x, p.y, p.size * 4.2, a * 0.6);
    g.globalAlpha = a;
    g.strokeStyle = `rgb(${p.color})`;
    g.lineWidth = p.size;
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.lineTo(p.x - p.vx * p.tail * (p.to ? 0 : 1), p.y - p.vy * p.tail * (p.to ? 0 : 1) - 0.01);
    g.stroke();
    // раскалённая голова белее хвоста, пока искра молодая
    if (p.age < p.life * 0.45) {
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(p.x, p.y, p.size * 0.62, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

/** Ночь под салютом: звёзды и заснеженный городок с огнями в окнах. Рисуется один раз. */
function paintTown(c: HTMLCanvasElement, w: number, h: number, dpr: number): void {
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  if (!g) return;
  g.scale(dpr, dpr);
  const rnd = mulberry32(2027);
  for (let i = 0; i < (w * h) / 3200; i++) {
    g.fillStyle = `rgb(255 255 255 / ${(0.15 + rnd() * 0.6).toFixed(2)})`;
    g.beginPath();
    g.arc(rnd() * w, rnd() * h * 0.75, 0.4 + rnd() ** 4 * 1.1, 0, Math.PI * 2);
    g.fill();
  }
  // зарево города над крышами
  const haze = g.createLinearGradient(0, h - 190, 0, h);
  haze.addColorStop(0, 'rgb(255 170 120 / 0)');
  haze.addColorStop(1, 'rgb(255 170 120 / 0.26)');
  g.fillStyle = haze;
  g.fillRect(0, h - 190, w, 190);
  // три гряды домов: дальние светлее и мельче (воздух), ближние темнее; крыши под снегом, между ними башни и ели
  for (const [depth, base, body, snow] of [
    [0, 88, '#262c5c', '#56659c'],
    [1, 58, '#181d44', '#93a3d6'],
    [2, 28, '#0d1130', '#dbe5ff'],
  ] as const) {
    let x = -20 - rnd() * 20;
    while (x < w + 10) {
      const kind = rnd();
      const bw = (kind < 0.25 ? 15 + rnd() * 8 : 24 + rnd() * 26) * (1 + depth * 0.3);
      const top = h - base - rnd() * 22 - (kind < 0.25 ? 26 + rnd() * 24 : 0);
      const roof = bw * (kind < 0.25 ? 0.95 : 0.3 + rnd() * 0.22);
      g.fillStyle = body;
      g.fillRect(x, top - 1, bw, h - top + 1);
      const cell = 6 + depth * 2;
      for (let wy = top + cell * 0.9; wy < h; wy += cell * 1.7) {
        for (let wx = x + cell * 0.6; wx + cell * 0.5 < x + bw - 2; wx += cell * 1.35) {
          if (rnd() < 0.5) continue;
          g.fillStyle = `rgb(${rnd() < 0.85 ? '255 204 118' : '188 212 255'} / ${(0.4 + depth * 0.22).toFixed(2)})`;
          g.fillRect(wx, wy, cell * 0.46, cell * 0.7);
        }
      }
      // снег лежит на всём скате и мягко нависает над стеной
      g.fillStyle = snow;
      g.beginPath();
      g.moveTo(x - 3, top + 1);
      g.quadraticCurveTo(x + bw * 0.28, top - roof * 0.42, x + bw / 2, top - roof);
      g.quadraticCurveTo(x + bw * 0.72, top - roof * 0.42, x + bw + 3, top + 1);
      for (let k = 4; k >= 0; k--) g.quadraticCurveTo(x + (bw * (k + 0.5)) / 5, top + 3 + depth + (k % 2), x + (bw * k) / 5 - (k === 0 ? 3 : 0), top + 1);
      g.fill();
      x += bw;
      // ель в просвете между домами
      if (rnd() < 0.4) {
        const th = (22 + rnd() * 16) * (1 + depth * 0.35);
        for (let k = 0; k < 3; k++) {
          const ty = h - base + 12 - th + k * th * 0.26;
          for (const [tint, half, fall] of [['#0f2f33', 0.2 + k * 0.07, 0.42], [snow, 0.1 + k * 0.035, 0.2]] as const) {
            g.fillStyle = tint;
            g.beginPath();
            g.moveTo(x + th * 0.2, ty);
            g.lineTo(x + th * (0.2 + half), ty + th * fall);
            g.lineTo(x + th * (0.2 - half), ty + th * fall);
            g.fill();
          }
        }
        x += th * 0.4;
      }
    }
  }
}

/**
 * Салют. Кнопкой — небо во весь экран: залп за залпом, год искрами, финал; нажатие на небо пускает ракету ровно туда, «Ещё залп» — для
 * клавиатуры. Начался сам (полночь) — летит поверх страницы, чуть притемнив её, касаний не принимает и заканчивается сам.
 */
export default function Fireworks({ salute }: { salute: Salute }) {
  const byHand = salute.by === 'hand';
  const panel = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const town = useRef<HTMLCanvasElement | null>(null);
  const fire = useRef<(l: Launch) => void>(() => undefined);
  const [ending, setEnding] = useState(false);
  const close = () => endSalute(salute.id);
  useModal({ open: byHand, onClose: close, panelRef: panel });

  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) {
      // холста нет — показывать нечего; ручное окно закроет человек
      if (salute.by === 'clock') endSalute(salute.id);
      return undefined;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const show = makeShow(window.innerWidth, window.innerHeight);
    const fit = () => {
      show.w = window.innerWidth;
      show.h = window.innerHeight;
      c.width = Math.round(show.w * dpr);
      c.height = Math.round(show.h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (town.current) paintTown(town.current, show.w, show.h, dpr);
    };
    fit();
    const glow = makeGlow();
    const queue = program(letters(String(greetedYear(new Date())), Math.min(show.w * 0.78, 460)));
    let clock = 0;
    let calmFrom = 0;
    let last = 0;
    let frame = 0;
    fire.current = (l) => {
      launch(show, l, Math.random);
      calmFrom = clock;
    };
    const tick = (now: number) => {
      // вкладку прятали — не навёрстываем
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
      last = now;
      clock += dt;
      while (queue.length > 0 && queue[0]!.at <= clock) {
        const { shell } = queue.shift()!;
        launch(show, shell.text ? { ...shell, x: show.w / 2, y: show.h * 0.3 } : shell, Math.random);
        calmFrom = clock;
      }
      step(show, dt, Math.random);
      draw(g, show, glow);
      const over = queue.length === 0 && quiet(show) && clock - calmFrom > (salute.by === 'hand' ? IDLE : 1);
      if (over) {
        setEnding(true);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
    };
  }, [salute]);

  // небо гаснет, потом слой убирается
  useEffect(() => {
    if (!ending) return undefined;
    const t = window.setTimeout(() => endSalute(salute.id), 600);
    return () => window.clearTimeout(t);
  }, [ending, salute.id]);

  if (!byHand) {
    return createPortal(
      <div aria-hidden="true" className="salute salute-veil" data-salute="clock" data-ending={ending || undefined}>
        <canvas ref={canvas} className="salute-canvas" />
      </div>,
      document.body,
    );
  }
  return createPortal(
    <div ref={panel} role="dialog" aria-modal="true" aria-label="Салют" tabIndex={-1} className="salute salute-night" data-salute="hand" data-ending={ending || undefined}>
      <canvas ref={town} aria-hidden="true" className="salute-canvas" />
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="salute-canvas"
        onPointerDown={(e) => {
          fire.current({ x: e.clientX, y: e.clientY });
        }}
      />
      <button type="button" aria-label="Закрыть" onClick={close} className="salute-close press">
        <Icon name="close" size={22} />
      </button>
      <div className="salute-foot">
        <p>Нажмите на небо — ракета полетит туда</p>
        <button type="button" onClick={() => [0, 1, 2].forEach(() => fire.current({}))} className="salute-more press">
          Ещё залп
        </button>
      </div>
    </div>,
    document.body,
  );
}
