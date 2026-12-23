/** Как выглядят комок и снеговик: только рисование на холсте. `x`, `y` — центр нижнего комка. */

function ball(g: CanvasRenderingContext2D, x: number, y: number, r: number, dark: boolean): void {
  const fill = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.15, x, y, r * 1.1);
  fill.addColorStop(0, 'rgb(255 255 255)');
  fill.addColorStop(0.6, dark ? 'rgb(234 240 252)' : 'rgb(240 246 255)');
  fill.addColorStop(1, dark ? 'rgb(184 202 232)' : 'rgb(188 208 240)');
  g.fillStyle = fill;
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
    g.strokeStyle = 'rgb(120 156 210 / 0.55)';
    g.lineWidth = 0.8;
    g.stroke();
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
