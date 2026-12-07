# Снегопад: реалистичная физика и три режима качества — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Снег (зима и метель) с правдоподобной физикой, глубиной и новой графикой в трёх режимах — «Лёгкий» (Web Animations), «Живой» (Canvas 2D), «Кино» (WebGL) — с выбором по мощности устройства и ручной сменой в настройках.

**Architecture:** `engine.ts` остаётся «страницей» (блоки, сугробы, стряхивание, прокрутка); полёт частиц уходит за интерфейс `Sky` с тремя реализациями. Физика — одна чистая модель (`snow/physics.ts`): «Лёгкий» запекает её в ключевые кадры, «Живой» и «Кино» считают её каждый кадр на процессоре, а рисуют по-разному. «Живой» и «Кино» — ленивые файлы.

**Tech Stack:** TypeScript, React 18, Vite, Vitest + jsdom, Canvas 2D, WebGL1/2 (без библиотек), Web Animations API.

**Spec:** `docs/superpowers/specs/2026-12-07-snowfall-quality-modes-design.md`

## Global Constraints

- Только `winter` и `blizzard`; остальные сезоны ведут себя как сейчас.
- Настройка `finora-snow` в localStorage: `'auto' | 'lite' | 'live' | 'cinema'`, по умолчанию `'auto'` (ключ удаляется при «Авто», как у `finora-season`).
- «Авто»: «Живой»/«Кино» на 30 кадрах/с; ручной выбор — 60. `Save-Data` или низкий заряд без зарядки → «Лёгкий».
- Понижение: время кадра хуже 75 % целевой частоты ≥ 2 с → шаг вниз до конца сеанса; запоминается только второе понижение подряд с того же режима; запомненное сбрасывается через 7 дней.
- «Кино» без WebGL или при потере контекста → «Живой».
- На блоки во всех режимах ложится не больше хлопьев, чем `particleCount(preset.count, w, h)` (как сейчас).
- Прокрутка снег не толкает; толкает `pointermove` (мышь всегда, палец — пока браузер не начал прокрутку).
- Основной файл ≤ 183 КБ gzip; каждый новый ленивый файл ≤ 40 КБ gzip (`npm run check:bundle`). Никаких новых зависимостей.
- Слой снега: `pointer-events: none`, `aria-hidden`, стоп на скрытой вкладке; при «уменьшить движение» слоя нет (уже так).
- Тексты интерфейса — по-русски, как в соседних настройках. Комментарии в коде — по-русски, в стиле файла.
- Выпуск 0.17.0 + запись в `src/features/whatsnew/releases.ts`.

## Review Focus

1. Смена темы (светлая/тёмная) во время снегопада в «Живом»/«Кино» — картинки и цвета обновляются без перезапуска и без утечки холстов. Тест в Task 6.
2. Быстрая смена режима в настройках (Кино → Лёгкий → Кино) пока грузится ленивый файл — не остаются два неба и висящие циклы `requestAnimationFrame`. Тест в Task 8.
3. Скрытая вкладка: цикл кадров останавливается и проверка частоты кадров не считает паузу «тормозами». Тест в Task 5 (`FrameGuard.reset`) и Task 6.
4. Изменение размера окна / поворот телефона в «Живом»/«Кино»: холст меняет размер, частицы перераспределяются, не «вываливаются» волной. Тест в Task 6.
5. Стряхивание сугроба нажатием и параллакс при прокрутке работают во всех трёх режимах. Тест в Task 8.

---

### Task 1: Настройка режима снега

**Files:**
- Modify: `src/season/season.ts` (типы), `src/theme.ts` (чтение/запись/хук рядом с `readSeasonPref`)
- Test: `src/season/season.test.ts`, `src/season/SeasonHost.test.tsx` (блок «выбор … хранится на устройстве»)

**Interfaces:**
- Produces: в `season.ts` — `type SnowTier = 'lite' | 'live' | 'cinema'`, `type SnowQuality = 'auto' | SnowTier`, `SNOW_QUALITIES: readonly SnowQuality[]` (в этом порядке: auto, lite, live, cinema), `DEFAULT_SNOW_QUALITY = 'auto'`, `isSnowQuality(v: string | null): v is SnowQuality`, `isSnowSeason(s: SeasonKind): boolean` (winter | blizzard). В `theme.ts` — `readSnowQuality(): SnowQuality`, `saveSnowQuality(q: SnowQuality): void` (шлёт `finora-theme-change`), `useSnowQuality(): [SnowQuality, (q) => void]`, `readSnowTierNow(): SnowTier | null` (атрибут `data-snow-tier` на `<html>`), `useSnowTierNow()`.

- [ ] **Step 1:** Тест `'режим снега хранится на устройстве'`: по умолчанию `'auto'`; `saveSnowQuality('cinema')` → `localStorage['finora-snow'] === 'cinema'`; `'auto'` удаляет ключ; испорченное `'ultra'` читается как `'auto'`. Тест `isSnowSeason`: true для winter/blizzard, false для остальных.
- [ ] **Step 2:** `npx vitest run src/season` — новые тесты падают.
- [ ] **Step 3:** Реализовать по образцу `readSeasonPref`/`saveSeasonPref`/`useSeasonPref`.
- [ ] **Step 4:** `npx vitest run src/season` — PASS.
- [ ] **Step 5:** Commit «Снег: настройка режима качества».

### Task 2: Шум и физическая модель

**Files:**
- Create: `src/season/snow/physics.ts`
- Test: `src/season/snow/physics.test.ts`

**Interfaces:**
- Produces:
  - `type Rng = () => number`; `mulberry32(seed: number): Rng`.
  - `noise3(x: number, y: number, t: number): number` — гладкий value noise в [-1, 1].
  - `curl(x: number, y: number, t: number, scale: number): [number, number]` — ротор шума (численная производная), поле без дивергенции, модуль ≲ 1.
  - `gust(t: number, seed: number): number` — общий порыв в [-1, 1]: сумма трёх синусов частот 0.071, 0.13, 0.31 Гц с весами 0.55/0.3/0.15 и фазами от seed.
  - `interface SnowEnv { vy: readonly [number, number]; wind: number; gustPx: number; turbulence: number; flutter: number; h: number; seed: number }` — `wind` — средний снос px/с (середина `preset.vx`), `gustPx` — амплитуда порыва px/с, `turbulence` — px/с местных вихрей.
  - `envFor(preset: SeasonPreset, h: number, seed: number): SnowEnv` — winter: gustPx 26, turbulence 14, flutter 6; blizzard: gustPx 90, turbulence 40, flutter 3.
  - `interface Body { x: number; y: number; vx: number; vy: number; size01: number; z: number; tau: number; phase: number }`
  - `terminalVelocity(size01: number, vy: readonly [number, number]): number` = `vy[0] + (vy[1]-vy[0]) * Math.sqrt(size01)`.
  - `airAt(x: number, y: number, t: number, z: number, env: SnowEnv): [number, number]` — скорость воздуха: `wind + gustPx*gust(t,seed)*(0.4+0.6z)` + `turbulence*curl(...)`.
  - `step(b: Body, dt: number, t: number, env: SnowEnv): void` — релаксация `v += (target - v) * (1 - exp(-dt/tau))`, target = air + (0, vt) + flutter `(sin(t*ω+phase)*flutter, 0)`, где ω = 2.2 + 1.6·(1−size01); затем `x += vx*dt; y += vy*dt`.
  - `bakePath(b: Body, env: SnowEnv, startY: number, endY: number, t0: number, stepDt?: number, every?: number): { t: number; x: number; y: number }[]` — интегрирует с шагом 1/30 с, точка каждые 0,25 с, последняя — при `y ≥ endY`; не больше 240 точек (дальше обрывает).

- [ ] **Step 1:** Тесты:
  - `terminalVelocity` монотонна по size01 и на краях равна `vy[0]`, `vy[1]`.
  - `noise3` в [-1, 1] на 1000 случайных точках; непрерывность: |n(x)−n(x+0.001)| < 0.01.
  - дивергенция `curl` численно ≈ 0: |∂vx/∂x + ∂vy/∂y| < 0.05·max|v| на 200 точках.
  - `gust` в [-1, 1], не периодичен на 60 с (значения на t и t+60 различаются хотя бы в одной из 20 точек более чем на 0.05).
  - `step` без ветра (`wind=gustPx=turbulence=flutter=0`) за 5 с выводит `vy` к `terminalVelocity` с точностью 1 %.
  - `bakePath`: первая точка y = startY, последняя ≥ endY, интервалы t ≈ 0.25, длина ≤ 240; один `mulberry32(1)` → одинаковый путь дважды.
- [ ] **Step 2:** `npx vitest run src/season/snow` — FAIL.
- [ ] **Step 3:** Реализовать; `noise3` — хеш решётки + трилинейная интерполяция со smoothstep.
- [ ] **Step 4:** `npx vitest run src/season/snow` — PASS.
- [ ] **Step 5:** Commit «Снег: физическая модель и поле ветра».

### Task 3: Выбор режима и защита от тормозов

**Files:**
- Create: `src/season/snow/tier.ts`
- Test: `src/season/snow/tier.test.ts`

**Interfaces:**
- Consumes: `SnowTier`, `SnowQuality` (Task 1).
- Produces:
  - `interface DeviceHints { cores: number; memoryGb: number | null; saveData: boolean; lowBattery: boolean; webgl: 'none' | 'software' | 'hardware' }`
  - `pickTier(h: DeviceHints): SnowTier` — saveData/lowBattery → lite; cores ≤ 2 или memoryGb ≤ 2 → lite; webgl === 'hardware' и cores ≥ 6 и (memoryGb === null или ≥ 4) → cinema; иначе live.
  - `interface DemoteMemo { from: SnowTier; count: number; at: number }`
  - `capByMemo(tier: SnowTier, memo: DemoteMemo | null, now: number): SnowTier` — если memo.count ≥ 2, now − at < 7 сут и tier ≥ memo.from → на шаг ниже memo.from.
  - `afterDemotion(memo: DemoteMemo | null, from: SnowTier, now: number): DemoteMemo` — тот же from и < 7 сут → count+1, иначе count 1.
  - `afterStable(memo: DemoteMemo | null, tier: SnowTier): DemoteMemo | null` — tier === memo.from → null (сеанс без тормозов сбрасывает серию).
  - `resolveTier(q: SnowQuality, h: DeviceHints, memo: DemoteMemo | null, now: number): { tier: SnowTier; fps: 30 | 60; auto: boolean }` — ручной выбор: fps 60, cinema без webgl → live; auto: fps 30.
  - `lower(t: SnowTier): SnowTier`.
  - `class FrameGuard { constructor(targetFps: number); frame(now: number): boolean; reset(now: number): void }` — `true`, когда за последние ≥ 2 с средняя частота < 0.75·target; первая 1 с после reset не считается; интервал > 250 мс (вкладка спала) вызывает reset.
  - `readHints(): DeviceHints` (navigator, WebGL `WEBGL_debug_renderer_info`: SwiftShader/llvmpipe/Software → software), `readMemo(): DemoteMemo | null`, `writeMemo(m: DemoteMemo | null): void` (ключ `finora-snow-demote`).
- [ ] **Step 1:** Тесты на каждую функцию: таблица `pickTier` (8 строк: saveData, lowBattery, 2 ядра, 2 ГБ, software 8 ядер → live, hardware 8 ядер null-память → cinema, hardware 4 ядра → live, hardware 8 ядер 3 ГБ → live); серия memo (понижение, понижение → count 2 → cap; через 8 сут не действует; afterStable сбрасывает); `resolveTier` ручной cinema + webgl none → live, fps 60; auto → fps 30; `FrameGuard(30)`: 3 с по 33 мс → false; 3 с по 60 мс → true; пауза 5 с между кадрами → не true.
- [ ] **Step 2:** FAIL. **Step 3:** реализовать. **Step 4:** PASS.
- [ ] **Step 5:** Commit «Снег: выбор режима по устройству и понижение при тормозах».

### Task 4: Новая графика снега и сугроба

**Files:**
- Modify: `src/season/sprites.ts` (новая функция), `src/season/engine.ts` (`drawCap`)
- Test: `src/season/sprites.test.ts` (создать)

**Interfaces:**
- Produces: `interface SnowSprites { flakes: Sprite[]; bokeh: Sprite; haze: Sprite }`; `snowSprites(season: 'winter' | 'blizzard', dark: boolean, dpr: number): SnowSprites` — flakes: 3 «кома» (5–7 мягких перекрывающихся долей со случайными сдвигами от `mulberry32(i)`, вес 6), пластинка (шестиугольник с мягким краем, вес 2, turn), 2 дендрита с разными веточками (вес 1, boost 2, turn); у метели плюс два `windDot`-штриха (вес 6) как сейчас; bokeh — крупный размытый диск с чуть более ярким краем; haze — крошечная тусклая точка. Цвета — по правилу нынешней `particleSprites` (светлая тема: голубой, без белой середины).
- `particleSprites` для winter/blizzard возвращает `snowSprites(...).flakes` (чтобы старый код продолжал работать).
- Сугроб (`drawCap`): освещённый сверху градиент (3 остановки), зернистость (холст шума 32×32, `createPattern`, альфа 0.06), искорки — 1 на ~40 px ширины в точках `seed`-детерминированных, только где высота столбика > 3 px, мягкая голубая тень полосой 6 px под линией основания (на карточке), козырёк — нижний край свисает до 4 px с закруглением у краёв сугроба.
- [ ] **Step 1:** Тест (jsdom холст через имеющийся в проекте мок `canvas`, если есть; иначе проверяем структуру): `snowSprites('winter', false, 1)` → 6 flakes, у дендритов `turn === true` и `boost > 1`; у `'blizzard'` есть 2 нетурн-штриха; все `half ≥ r`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS (`npx vitest run src/season`).
- [ ] **Step 5:** Commit «Снег: комья, пластинки, дендриты и объёмный сугроб».

### Task 5: Интерфейс неба и «Лёгкий» с запечённой физикой

**Files:**
- Create: `src/season/sky/types.ts`, `src/season/sky/lite.ts`
- Modify: `src/season/engine.ts` (вынести полёт частиц в `lite.ts`, подключить через `Sky`)
- Modify: `src/styles/look.css` (`.season-plane` — контейнер плана: `position:absolute; inset:0; will-change: transform`)
- Test: `src/season/sky/lite.test.ts`

**Interfaces:**
- Produces (`sky/types.ts`):
  ```ts
  export interface Lander { id: number; x: number; y: number; before: number; size: number; sprite: number }
  export interface SkyCtx { host: HTMLElement; preset: SeasonPreset; season: SeasonKind; w: number; h: number; dpr: number; dark: boolean; fps: 30 | 60 }
  export interface Sky {
    resize(w: number, h: number, dpr: number): void;
    theme(dark: boolean): void;
    /** страницу прокрутили на dy px */
    scroll(dy: number): void;
    /** хлопья, которые могут лечь; before — y при прошлом вызове */
    landers(): readonly Lander[];
    /** хлопье легло — запустить его сверху заново */
    respawn(id: number): void;
    /** спрайт по номеру (для сугроба/россыпи и стряхивания) */
    sprite(i: number): Sprite | undefined;
    pause(): void; resume(): void; stop(): void;
    /** «Живой»/«Кино» зовут при тормозах (FrameGuard) и потере контекста */
    onDemote?: (reason: 'slow' | 'lost') => void;
  }
  ```
- `createLiteSky(ctx: SkyCtx): Sky` в `lite.ts`. Для несnежных сезонов — нынешнее поведение без изменений (аналитический путь `xOf/yOf`). Для снега:
  - три контейнера `.season-plane` (дальний z∈[0,0.33), средний, ближний); каждый ведёт одну WAAPI-анимацию `translateX` по `gust(t, seed)·gustPx·(0.4+0.6·zплана)·0.8` с ключевыми кадрами раз в 1 с на 120 с, `iterations: Infinity`;
  - путь хлопья — `bakePath` (Task 2); положение для приземления — линейная интерполяция по запечённым точкам + сдвиг плана по той же `gust`;
  - когда путь пройден (часы обернулись), хлопье перезапекается (не повторяет путь);
  - на блоки ложатся только хлопья среднего плана, `count = particleCount(preset.count, w, h)`; дальний — `round(count·0.6)` точек `haze`; ближний — 3–5 `bokeh`, без приземления;
  - блик у дендритов/пластинок: прозрачность в тех же ключевых кадрах `alpha·(0.85 + 0.15·|sin(3·angle)|^8)`.
- engine.ts: `land()` работает через `sky.landers()`/`sky.respawn(id)`; `fling`, сугробы, стряхивание, наблюдатели — без изменений; `startSeason(sky, ground, season, quality = 'auto')`.
- [ ] **Step 1:** Тест: `createLiteSky` для `'spring'` создаёт `particleCount` элементов `.season-flake` без `.season-plane`; для `'winter'` — 3 `.season-plane`, `landers().length === particleCount(...)`; после `respawn(id)` у этого хлопья `y` вверху (< 0); `stop()` очищает host. Существующие тесты `src/season` и `SeasonHost.test.tsx` проходят без изменений.
- [ ] **Step 2–4:** FAIL → реализовать → PASS (`npx vitest run src/season`).
- [ ] **Step 5:** Commit «Снег: небо за интерфейсом, «Лёгкий» с ветром, планами и запечённой физикой».

### Task 6: «Живой» — симуляция на Canvas 2D

**Files:**
- Create: `src/season/sky/sim.ts` (общий для «Живого» и «Кино»: частицы, цикл кадров, толчок пальцем, приземление), `src/season/sky/canvas2d.ts`
- Test: `src/season/sky/sim.test.ts`

**Interfaces:**
- Consumes: `Sky`, `SkyCtx`, `Lander` (Task 5); `step`, `envFor`, `terminalVelocity`, `mulberry32` (Task 2); `FrameGuard` (Task 3); `snowSprites` (Task 4).
- Produces:
  - `interface Renderer { resize(w: number, h: number, dpr: number): void; draw(p: Particles, n: number, sprites: SnowSprites): void; theme(sprites: SnowSprites): void; destroy(): void; onLost?: () => void }`
  - `interface Particles { x, y, vx, vy, size, z, alpha, angle, spin, kind: Float32Array /*kind: 0 haze, 1 flake, 2 bokeh*/; sprite: Uint8Array; lands: Uint8Array }`
  - `createSimSky(ctx: SkyCtx, make: (canvas: HTMLCanvasElement) => Renderer | null, count: number): Sky` в `sim.ts`; `null` от `make` → `onDemote('lost')`.
  - `createLiveSky(ctx: SkyCtx): Sky` в `canvas2d.ts` = `createSimSky(ctx, canvas2dRenderer, count)`, где count = `particleCount(preset.count, w, h) · 4` (на блоки ложатся только `particleCount(...)` штук).
- Цикл: `requestAnimationFrame`, кадр пропускается, если с прошлого прошло < `1000/fps − 2` мс; `dt` ограничен 1/20 с; `FrameGuard.frame` → `onDemote('slow')`; `pause()` отменяет rAF и `FrameGuard.reset`.
- Холст: `position: fixed; inset: 0` внутри host, разрешение `min(dpr, 1.5)`.
- Толчок: `pointermove` (passive, на document): частицам в радиусе 90 px добавляется `0.35 · v_указателя · (1 − d/90)` к скорости; `pointercancel` сбрасывает след.
- Прокрутка: `scroll(dy)` сдвигает `y -= dy · (0.3 + 0.6·z)` (как нынешний `k`).
- Вышедшие за низ/бока — заново сверху со случайным x.
- [ ] **Step 1:** Тесты с фейковым `Renderer` и ручным rAF (`vi.stubGlobal('requestAnimationFrame', …)`): после 60 кадров по 16 мс все частицы сместились вниз; при fps 30 `draw` вызывается ~вдвое реже, чем кадров rAF; `scroll(100)` уменьшает y; `resize` меняет число частиц и зовёт `renderer.resize`; `theme(true)` зовёт `renderer.theme`; `pause()` — rAF отменён; `make` → null → `onDemote('lost')`; FrameGuard при кадрах по 80 мс → `onDemote('slow')`; `landers()` возвращает ровно `particleCount(...)` элементов.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5:** Commit «Снег: режим «Живой» — физика в каждом кадре и толчок пальцем».

### Task 7: «Кино» — WebGL

**Files:**
- Create: `src/season/sky/webgl.ts`
- Test: `src/season/sky/webgl.test.ts`

**Interfaces:**
- Consumes: `createSimSky`, `Renderer`, `Particles` (Task 6).
- Produces: `createCinemaSky(ctx: SkyCtx): Sky` = `createSimSky(ctx, webglRenderer, count)`, count = `particleCount(preset.count, w, h) · 28` (≈ 1200 на телефон); `webglRenderer(canvas): Renderer | null` — `getContext('webgl2') ?? getContext('webgl')`, без контекста → null.
- Рисование: на кадр — один буфер квадратов (6 вершин на частицу, `DYNAMIC_DRAW`), одна отрисовка, смешивание `ONE, ONE_MINUS_SRC_ALPHA` (premultiplied). Фрагментный шейдер — процедурный хлопок: мягкий диск, размытие по `blur = |z − 0.5|·2` (ближние — боке с чуть ярким краем, дальние — мягкие точки), лёгкая неровность края шумом по углу. Размытие в движении: квадрат вытянут вдоль скорости на `|v|·dt·1.5`, альфа делится на коэффициент вытяжения. Цвет — из темы (светлая: голубой, тёмная: белый с голубым).
- `webglcontextlost` → `onLost()`.
- [ ] **Step 1:** Тесты: без WebGL (jsdom) `webglRenderer` → null и `createCinemaSky` зовёт `onDemote('lost')`; с замоканным контекстом (объект с нужными методами-шпионами) `draw` делает ровно один `drawArrays` с `6·n` вершинами; событие `webglcontextlost` на холсте → `onLost`.
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5:** Commit «Снег: режим «Кино» на WebGL — глубина резкости и размытие в движении».

### Task 8: Подключение режимов в движке

**Files:**
- Modify: `src/season/engine.ts`, `src/season/SeasonLayers.tsx`
- Test: `src/season/engine.test.ts` (создать), `src/season/SeasonHost.test.tsx`

**Interfaces:**
- Consumes: `resolveTier`, `readHints`, `readMemo`, `writeMemo`, `afterDemotion`, `afterStable`, `capByMemo`, `lower` (Task 3); `createLiteSky` (Task 5); ленивые `import('./sky/canvas2d')`, `import('./sky/webgl')`.
- Поведение `startSeason(sky, ground, season, quality)`:
  - не снег → «Лёгкий», как раньше;
  - снег: `resolveTier` → сразу «Лёгкий»; если нужен «Живой»/«Кино» — после загрузки файла «Лёгкий» останавливается и заменяется (если за это время не вызвали остановку и не сменился запрос — токен запуска);
  - `onDemote('slow')` в «Авто» → `writeMemo(afterDemotion(...))`, замена на `lower(tier)`; при ручном выборе `'slow'` игнорируется; `'lost'` → «Живой» всегда;
  - через 60 с без понижения в «Авто» → `writeMemo(afterStable(...))`;
  - `document.documentElement.dataset.snowTier` = текущий режим, удаляется при остановке.
- `SeasonLayers.tsx`: `useSnowQuality()`; эффект зависит от `[season, quality]`.
- [ ] **Step 1:** Тесты: `startSeason(..., 'winter', 'lite')` ставит `data-snow-tier="lite"` и не грузит ленивые файлы (`vi.mock('./sky/canvas2d')` не вызван); `'live'` после ожидания промиса — `data-snow-tier="live"`, лёгкие `.season-flake` убраны; остановка до загрузки файла → после загрузки ничего не создано, атрибута нет; `onDemote('slow')` в «Авто» → режим ниже и в localStorage `finora-snow-demote` с `count: 1`; смена `quality` в `SeasonHost` перезапускает эффект; стряхивание (`pointerdown/pointerup` по `.card`) работает в «Живом» (сугроб очищен).
- [ ] **Step 2–4:** FAIL → реализовать → PASS (`npx vitest run src/season`).
- [ ] **Step 5:** Commit «Снег: выбор режима, ленивая загрузка и понижение при тормозах».

### Task 9: Настройки, выпуск, проверка

**Files:**
- Modify: `src/features/settings/AppearanceSection.tsx`, `src/features/settings/AppearanceSection.test.tsx`, `src/features/whatsnew/releases.ts`, `package.json` (0.17.0), при необходимости `scripts/check-bundle.mjs` (только с обоснованием)
- Test: `AppearanceSection.test.tsx`

**Interfaces:**
- Consumes: `useSnowQuality`, `useSnowTierNow`, `SNOW_QUALITIES` (Task 1).
- UI под «Сезонные эффекты» (виден при включённых эффектах): заголовок «Качество снега», текст «Лёгкий бережёт батарею, Живой — снег отзывается на палец, Кино — объёмный снег с глубиной. «Авто» выбирает по мощности устройства.» + при «Авто» и идущем снеге: « Сейчас — {Лёгкий|Живой|Кино}.»; `ChipPicker` с подписями «Авто», «Лёгкий», «Живой», «Кино», `ariaLabel="Качество снега"`.
- Запись в «Что нового» 0.17.0 (дата 2026-12-07): ❄️ снег падает по-настоящему: ветер с порывами, хлопья разной формы, глубина; ⚙️ три режима качества, «Авто» подбирает под телефон, поменять — Настройки → Оформление.
- [ ] **Step 1:** Тест: чипы «Качество снега» видны при включённых эффектах и скрыты при выключенных; клик «Кино» → `readSnowQuality() === 'cinema'`; при `data-snow-tier="live"` и «Авто» текст содержит «Сейчас — Живой».
- [ ] **Step 2–4:** FAIL → реализовать → PASS.
- [ ] **Step 5:** Полная проверка: `npm run check && npm run lint && npm test && npm run build && npm run check:bundle` — всё зелёное.
- [ ] **Step 6:** Ручная проверка Playwright (`npm run preview`): зима и метель × 3 режима × светлая/тёмная, прокрутка, стряхивание; скриншоты (deviceScaleFactor 2) — в PR.
- [ ] **Step 7:** Commit «0.17.0: снегопад — три режима качества», push.
