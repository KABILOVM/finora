/** Как выглядят комок, снеговик и осколки: только рисование на холсте. `x`, `y` — центр нижнего комка. */

function ball(g: CanvasRenderingContext2D, x: number, y: number, r: number, dark: boolean, turn = 0): void {
  g.fillStyle = dark ? 'rgb(233 236 242)' : 'rgb(250 252 255)';
  g.beginPath();
  // чуть неровный край: комок слеплен руками
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const k = 1 + 0.035 * Math.sin(a * 3 + r) + 0.025 * Math.sin(a * 5);
    const px = x + Math.cos(a) * r * k;
    const py = y + Math.sin(a) * r * k;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
  if (!dark) {
    g.strokeStyle = 'rgb(150 176 220 / 0.7)';
    g.lineWidth = 1;
    g.stroke();
  }
  // одна мягкая тень снизу — объём без градиентов
  g.fillStyle = 'rgb(150 170 205 / 0.22)';
  g.beginPath();
  g.arc(x, y, r * 0.96, 0.05 * Math.PI, 0.8 * Math.PI);
  g.quadraticCurveTo(x, y + r * 0.45, x + Math.cos(0.05 * Math.PI) * r * 0.96, y + Math.sin(0.05 * Math.PI) * r * 0.96);
  g.fill();
  // ямки на боку поворачиваются вместе с комком: видно, что он катится
  g.fillStyle = 'rgb(140 162 200 / 0.35)';
  for (const [at, far, size] of [[0, 0.55, 0.11], [2.3, 0.4, 0.08], [4.1, 0.62, 0.07]] as const) {
    g.beginPath();
    g.arc(x + Math.cos(at + turn) * r * far, y + Math.sin(at + turn) * r * far, Math.max(0.8, r * size), 0, Math.PI * 2);
    g.fill();
  }
}

export const drawBall = ball;

/** Где центр головы относительно центра туловища. */
export const headLift = (body: number, head: number): number => body + head * 0.6;

/** Снеговик; `look` — куда он смотрит: −1 влево … 1 вправо (за мышью). */
export function drawSnowman(g: CanvasRenderingContext2D, x: number, y: number, body: number, head: number, look: number, dark: boolean): void {
  // руки-веточки за туловищем
  g.strokeStyle = 'rgb(122 90 66)';
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.beginPath();
  for (const side of [-1, 1]) {
    const ax = x + side * body * 0.8;
    const ay = y - body * 0.25;
    const ex = x + side * body * 1.55;
    const ey = y - body * 0.62;
    g.moveTo(ax, ay);
    g.lineTo(ex, ey);
    const mx = (ax + ex) / 2;
    const my = (ay + ey) / 2;
    g.moveTo(mx, my);
    g.lineTo(mx + side * body * 0.12, my - body * 0.3);
  }
  g.stroke();
  ball(g, x, y, body, dark);
  const hy = y - headLift(body, head);
  ball(g, x, hy, head, dark);
  const turn = look * head * 0.22;
  g.fillStyle = 'rgb(40 42 52)';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.arc(x + turn + side * head * 0.3, hy - head * 0.2, Math.max(1.2, head * 0.11), 0, Math.PI * 2);
    g.fill();
  }
  // морковка: смотрит на нас — кружок, смотрит вбок — длинная
  const nx = x + turn;
  const ny = hy + head * 0.12;
  const thick = head * 0.13;
  g.fillStyle = 'rgb(232 122 66)';
  g.beginPath();
  g.moveTo(nx, ny - thick);
  g.lineTo(nx + look * head * 0.85, ny + thick * 0.3);
  g.lineTo(nx, ny + thick);
  g.closePath();
  g.fill();
  g.beginPath();
  g.arc(nx, ny, thick, 0, Math.PI * 2);
  g.fill();
}

/** Осколки: куски снега (тающие — меньше и прозрачнее); `ox`, `oy` — левый верхний угол холста. */
export function drawDebris(g: CanvasRenderingContext2D, chunks: readonly { x: number; y: number; r: number; lain: number }[], melt: number, ox: number, oy: number, dark: boolean): void {
  g.fillStyle = dark ? 'rgb(233 236 242)' : 'rgb(232 240 253)';
  g.strokeStyle = 'rgb(150 176 220 / 0.7)';
  for (const c of chunks) {
    const k = Math.max(0, 1 - c.lain / melt);
    g.globalAlpha = 0.35 + 0.65 * k;
    g.beginPath();
    g.arc(c.x - ox, c.y - oy, c.r * (0.45 + 0.55 * k), 0, Math.PI * 2);
    g.fill();
    if (!dark && c.r > 2.5) g.stroke();
  }
  g.globalAlpha = 1;
}
