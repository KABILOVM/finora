import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { GENERATED_ACCENTS } from './lib/accentSpecs';
import { buildPalette, generatedAccentsCss, GENERATED_BEGIN, GENERATED_END, normalizeHex, paletteFromHex, paletteProblems, PALETTE_KEYS, specFromHex } from './lib/palette';
import { SKINS } from './skins';
import { ACCENTS, DEFAULT_ACCENT } from './theme';

/**
 * Палитры акцентов проверяются по самому src/index.css, а не по копии значений: в тестах CSS не подключается, поэтому файл
 * читается и разбирается. Любая правка цвета, которая роняет контраст, оставляет акцент без части переменных или расходится
 * с таблицей ACCENTS (src/theme.ts) и index.html, здесь не пройдёт.
 */
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8');
/** Файл рядом с тестом есть (читается так же, как index.css: existsSync с адресом из jsdom не работает). */
const exists = (relative: string): boolean => {
  try {
    readFileSync(new URL(relative, import.meta.url));
    return true;
  } catch {
    return false;
  }
};

type Rgb = readonly [number, number, number];
type Decls = Record<string, string>;

/** Правила index.css с их переменными (--имя: значение). Ключ — селектор в одну строку; комментарии выброшены. */
function parseRules(css: string): Map<string, Decls> {
  const rules = new Map<string, Decls>();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls: Decls = {};
    for (const d of (m[2] ?? '').matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) decls[d[1] ?? ''] = (d[2] ?? '').trim();
    // перед первым правилом могут стоять директивы без скобок («@tailwind base;»): селектор — то, что после последней «;»
    const selector = (m[1] ?? '').split(';').pop() ?? '';
    if (Object.keys(decls).length > 0) rules.set(selector.trim().replace(/\s+/g, ' '), decls);
  }
  return rules;
}

const rules = parseRules(read('./index.css'));
const LIGHT = rules.get(':root') ?? {};
const DARK = rules.get(":root[data-theme='dark']") ?? {};
const SYSTEM_DARK = rules.get(':root:not([data-theme])') ?? {};

/** Блок каждого акцента: у фиолетового он общий с :root (значения по умолчанию). */
const BLOCKS = new Map<string, Decls>();
for (const [selector, decls] of rules) {
  const m = /^(?::root, )?\[data-accent='([a-z]+)'\]$/.exec(selector);
  if (m?.[1]) BLOCKS.set(m[1], decls);
}

/**
 * Блок палитры каждого образа (src/skins.ts): `:root[data-skin='…'], [data-skin-scope='…']`. Вторая часть селектора отдаёт ту же палитру
 * любому элементу с data-skin-scope: так витрина образов рисует предпросмотр, не меняя образ всей страницы.
 * Шрифты и украшения лежат в других блоках, `html[data-skin]`.
 */
const SKIN_BLOCK_SELECTOR = /^:root\[data-skin='([a-z0-9]+)'\], \[data-skin-scope='\1'\]$/;
const SKIN_BLOCKS = new Map<string, Decls>();
for (const [selector, decls] of rules) {
  const m = SKIN_BLOCK_SELECTOR.exec(selector);
  if (m?.[1]) SKIN_BLOCKS.set(m[1], decls);
}

/** Какие переменные должен задавать каждый акцент: «-l» — светлая тема, «-d» — тёмная, ac-logo-* — цвета знака «$», общие для тем (см. комментарий в index.css). */
const LIGHT_KEYS = ['bg', 'surface-2', 'text', 'muted', 'border', 'border-strong', 'brand', 'brand-hover', 'accent', 'hero', 'orb-1', 'orb-2', 'orb-3', 'glass-shadow'];
const DARK_KEYS = ['bg', 'surface', 'surface-2', 'text', 'muted', 'border', 'border-strong', 'brand', 'brand-hover', 'on-brand', 'accent', 'hero-from', 'hero', 'orb-1', 'orb-2', 'orb-3'];
const LOGO_KEYS = ['logo-from', 'logo-to', 'logo-glyph'];
const REQUIRED = [...LIGHT_KEYS.map((k) => `ac-${k}-l`), ...DARK_KEYS.map((k) => `ac-${k}-d`), ...LOGO_KEYS.map((k) => `ac-${k}`)];

const WHITE: Rgb = [255, 255, 255];

function rgb(value: string | undefined, what: string): Rgb {
  const m = /^(\d{1,3}) (\d{1,3}) (\d{1,3})$/.exec(value ?? '');
  if (!m) throw new Error(`${what}: ожидалось «R G B», а там «${value}»`);
  const channels = [Number(m[1]), Number(m[2]), Number(m[3])] as const;
  if (channels.some((c) => c > 255)) throw new Error(`${what}: канал больше 255 («${value}»)`);
  return channels;
}

const toLinear = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb): number => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
/** Контраст WCAG двух цветов (от 1 до 21). */
const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Цвет fg с прозрачностью alpha поверх bg — как это рисует браузер (bg-brand/10 на карточке). */
const over = (fg: Rgb, alpha: number, bg: Rgb): Rgb => [0, 1, 2].map((i) => (fg[i] ?? 0) * alpha + (bg[i] ?? 0) * (1 - alpha)) as unknown as Rgb;
const hex = ([r, g, b]: Rgb): string => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;

/** Палитра, как её видит страница: переменные темы с подставленными значениями акцента. */
function palette(theme: Decls, accent: Decls): Record<string, Rgb> {
  const out: Record<string, Rgb> = {};
  for (const [name, value] of Object.entries(theme)) {
    const ref = /^var\(--([\w-]+)\)$/.exec(value);
    out[name] = rgb(ref ? accent[ref[1] ?? ''] : value, `--${name}`);
  }
  return out;
}

describe('цвета акцентов (src/index.css)', () => {
  it('у каждого акцента из ACCENTS есть блок в index.css, и лишних блоков нет', () => {
    expect([...BLOCKS.keys()].sort()).toEqual(ACCENTS.map((a) => a.id).sort());
  });

  it('фиолетовый — акцент по умолчанию, первый в списке и общий с :root (прежняя палитра без атрибута)', () => {
    expect(DEFAULT_ACCENT).toBe('violet');
    expect(ACCENTS[0]?.id).toBe('violet');
    expect(rules.get(":root, [data-accent='violet']")).toBeDefined();
  });

  it('акценты различаются: нет двух одинаковых главных цветов', () => {
    for (const key of ['ac-brand-l', 'ac-brand-d', 'ac-bg-l', 'ac-bg-d']) {
      const values = ACCENTS.map((a) => BLOCKS.get(a.id)?.[key]);
      expect(new Set(values).size, key).toBe(ACCENTS.length);
    }
  });

  describe('блоки тем берут нужные наборы', () => {
    const refs = (decls: Decls): string[] => Object.values(decls).flatMap((v) => /^var\(--([\w-]+)\)$/.exec(v)?.[1] ?? []);

    it('светлая берёт «-l», тёмная и «как в системе» — «-d»', () => {
      expect(refs(LIGHT).length).toBeGreaterThan(10);
      expect(refs(LIGHT).filter((r) => !r.endsWith('-l'))).toEqual([]);
      expect(refs(DARK).filter((r) => !r.endsWith('-d'))).toEqual([]);
      expect(refs(DARK).length).toBeGreaterThan(10);
    });

    it('«тёмная как в системе» совпадает с тёмной, выбранной вручную (два блока не расходятся)', () => {
      expect(SYSTEM_DARK).toEqual(DARK);
    });

    it('у обеих тем одни и те же токены', () => {
      expect(Object.keys(DARK).sort()).toEqual(Object.keys(LIGHT).sort());
    });
  });

  /** Проверки одной палитры (акцента или образа): состав переменных, строка состояния, знак «$», контрасты в обеих темах. */
  function paletteTests(block: Decls, bar: { light: string; dark: string }, what: string): void {
    it('описан целиком: светлая и тёмная палитра, значения — «R G B»', () => {
      expect(Object.keys(block).sort()).toEqual([...REQUIRED].sort());
      for (const key of REQUIRED) rgb(block[key], `--${key}`);
    });

    it('все ссылки тем на этот акцент находят переменную', () => {
      expect(() => palette(LIGHT, block)).not.toThrow();
      expect(() => palette(DARK, block)).not.toThrow();
    });

    it(`цвет строки состояния браузера (${what}.bar) совпадает с фоном страницы`, () => {
      expect(bar.light).toBe(hex(rgb(block['ac-bg-l'], '--ac-bg-l')));
      expect(bar.dark).toBe(hex(rgb(block['ac-bg-d'], '--ac-bg-d')));
    });

    it('знак «$»: белый значок и его светлый низ различимы на плитке (≥ 3:1, как у фиолетового знака)', () => {
      const [from, to, glyph] = LOGO_KEYS.map((k) => rgb(block[`ac-${k}`], `--ac-${k}`));
      for (const [what, tile] of [['начало градиента', from], ['конец градиента', to]] as const) {
        expect(contrast(WHITE, tile as Rgb), `белый на плитке (${what})`).toBeGreaterThanOrEqual(3);
        expect(contrast(glyph as Rgb, tile as Rgb), `низ значка на плитке (${what})`).toBeGreaterThanOrEqual(3);
      }
    });

    describe.each([
      ['светлая', LIGHT],
      ['тёмная', DARK],
    ] as const)('%s тема: контраст WCAG', (_name, theme) => {
      // Палитра считается внутри проверок (а не при сборке набора): сломанный акцент роняет свои тесты с понятным сообщением.
      let cached: Record<string, Rgb> | undefined;
      const color = (name: string): Rgb => {
        cached ??= palette(theme, block);
        const c = cached[name];
        if (!c) throw new Error(`в теме нет токена --${name}`);
        return c;
      };
      const ratio = (a: string, b: Rgb | string) => contrast(color(a), typeof b === 'string' ? color(b) : b);

      it('текст, приглушённый текст, brand и цвета денег читаются на bg, surface и surface-2 (≥ 4.5:1)', () => {
        for (const surface of ['bg', 'surface', 'surface-2']) {
          for (const fg of ['text', 'muted', 'brand', 'danger', 'income', 'expense', 'warning']) {
            expect(ratio(fg, surface), `${fg} на ${surface}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      });

      it('плашки предупреждения и тревоги: текст читается на warning-soft и danger-soft (≥ 4.5:1)', () => {
        for (const fg of ['warning', 'text', 'muted']) {
          expect(ratio(fg, 'warning-soft'), `${fg} на warning-soft`).toBeGreaterThanOrEqual(4.5);
        }
        for (const fg of ['danger', 'text']) {
          expect(ratio(fg, 'danger-soft'), `${fg} на danger-soft`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('рамки полей ввода различимы на всех поверхностях (≥ 3:1)', () => {
        for (const surface of ['bg', 'surface', 'surface-2']) {
          expect(ratio('border-strong', surface), `border-strong на ${surface}`).toBeGreaterThanOrEqual(3);
        }
      });

      it('текст кнопок и выбранных сегментов читается на brand, при наведении и на конце градиента', () => {
        expect(ratio('on-brand', 'brand'), 'on-brand на brand').toBeGreaterThanOrEqual(4.5);
        expect(ratio('on-brand', 'brand-hover'), 'on-brand на brand-hover').toBeGreaterThanOrEqual(4.5);
        // конец градиента кнопки (accent): жирный текст ≥ 16 px, для него достаточно 3:1
        expect(ratio('on-brand', 'accent'), 'on-brand на accent').toBeGreaterThanOrEqual(3);
        expect(ratio('on-danger', 'danger'), 'on-danger на danger').toBeGreaterThanOrEqual(4.5);
      });

      it('переключатель: выключенная дорожка видна на поверхностях, ручка видна на дорожке в обоих состояниях (≥ 3:1, WCAG 1.4.11)', () => {
        for (const surface of ['bg', 'surface', 'surface-2']) {
          expect(ratio('border-strong', surface), `дорожка (border-strong) на ${surface}`).toBeGreaterThanOrEqual(3);
        }
        expect(ratio('surface', 'border-strong'), 'выключено: ручка (surface) на дорожке (border-strong)').toBeGreaterThanOrEqual(3);
        expect(ratio('on-brand', 'brand'), 'включено: ручка (on-brand) на дорожке (brand)').toBeGreaterThanOrEqual(3);
      });

      it('brand читается на подсвеченной плашке (выбранный чип: bg-brand/10 и /15 на surface)', () => {
        for (const alpha of [0.1, 0.15]) {
          expect(ratio('brand', over(color('brand'), alpha, color('surface'))), `bg-brand/${alpha * 100}`).toBeGreaterThanOrEqual(4.5);
        }
      });

      it('белый текст читается на карточке «Всего» (градиент hero-from → hero, ≥ 4.5:1)', () => {
        expect(contrast(WHITE, color('hero-from')), 'hero-from').toBeGreaterThanOrEqual(4.5);
        expect(contrast(WHITE, color('hero')), 'hero').toBeGreaterThanOrEqual(4.5);
      });
    });
  }

  describe.each(ACCENTS.map((a) => [a.label, a] as const))('акцент «%s»', (_label, accent) => {
    paletteTests(BLOCKS.get(accent.id) ?? {}, accent.bar, 'ACCENTS');
  });

  // Образ — те же переменные, поэтому те же проверки: ни один клубный образ не должен делать текст нечитаемым ни в светлой, ни в тёмной теме
  describe.each(SKINS.filter((s) => s.bar !== null).map((s) => [s.label, s] as const))('образ «%s»', (_label, skin) => {
    paletteTests(SKIN_BLOCKS.get(skin.id) ?? {}, skin.bar ?? { light: '', dark: '' }, 'SKINS');
  });

  describe('образы оформления (src/skins.ts)', () => {
    it('у каждого клубного образа есть блок палитры в index.css, и лишних блоков нет', () => {
      expect([...SKIN_BLOCKS.keys()].sort()).toEqual(SKINS.filter((s) => !s.base && !s.resolves).map((s) => s.id).sort());
    });

    it('«Классика» первая в списке и без своего блока, как и «Классика (прежняя)»: цвет у них задаёт выбранный акцент', () => {
      expect(SKINS[0]?.id).toBe('classic');
      expect(SKINS[0]?.bar).toBeNull();
      expect(SKIN_BLOCKS.has('classic')).toBe(false);
      expect(SKINS[1]?.id).toBe('legacy');
      expect(SKINS[1]?.bar).toBeNull();
      expect(SKIN_BLOCKS.has('legacy')).toBe(false);
    });

    it('образ перекрывает акцент: селектор :root[data-skin] сильнее [data-accent] (иначе выбранный раньше акцент испортил бы образ)', () => {
      expect([...rules.keys()].some((sel) => SKIN_BLOCK_SELECTOR.test(sel))).toBe(true);
      // палитра образа не задана одним лишь :root[data-skin]: у каждого блока есть пара для предпросмотра
      expect([...rules.keys()].filter((sel) => /^:root\[data-skin='[a-z0-9]+'\]$/.test(sel))).toEqual([]);
      expect([...rules.keys()].filter((sel) => /data-accent/.test(sel) && /data-skin/.test(sel))).toEqual([]);
    });

    it('образы различаются: главные цвета и фоны не повторяются', () => {
      for (const key of ['ac-brand-l', 'ac-brand-d', 'ac-bg-l', 'ac-bg-d']) {
        const values = [...SKIN_BLOCKS.values()].map((b) => b[key]);
        expect(new Set(values).size, key).toBe(values.length);
      }
    });

    it('шрифты и украшения образа заданы отдельным блоком html[data-skin]: шрифт заголовков, узор и цвет рамки есть', () => {
      for (const skin of SKINS.filter((s) => !s.base && !s.resolves)) {
        const decls = rules.get(`html[data-skin='${skin.id}']`);
        expect(decls?.['skin-head'], `--skin-head у ${skin.id}`).toBeTruthy();
        expect(decls?.['skin-pattern'], `--skin-pattern у ${skin.id}`).toBeTruthy();
        expect(decls?.['skin-line'], `--skin-line у ${skin.id}`).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
        // украшение — рисунок или цифра; у части образов его нет
        const mark = decls?.['skin-mark'];
        const text = decls?.['skin-mark-text'];
        if (mark !== undefined) expect(mark, `--skin-mark у ${skin.id}`).toContain('url(');
        if (text !== undefined) expect(text, `--skin-mark-text у ${skin.id}`).toMatch(/^'[^']{1,3}'$/);
      }
    });

    /** У этих шрифтов одно начертание, и в имени файла стоит оно, а не «wght» (переменная ось). */
    const SINGLE_WEIGHT: Record<string, string> = { 'cormorant-garamond': '700', marmelad: '400', forum: '400', 'bad-script': '400' };

    it('шрифт заголовков каждого образа подключён: три файла (кириллица, её расширение с таджикскими буквами, латиница) и @font-face', () => {
      const css = read('./index.css');
      const families = new Set<string>();
      for (const skin of SKINS.filter((s) => !s.base && !s.resolves)) {
        const first = /^'([^']+)'/.exec(rules.get(`html[data-skin='${skin.id}']`)?.['skin-head'] ?? '')?.[1];
        if (first && first !== 'Onest') families.add(first);
      }
      expect(families.size, 'у образов должны быть свои шрифты').toBeGreaterThan(4);
      for (const family of families) {
        const stem = family.toLowerCase().replace(/ /g, '-');
        for (const subset of ['cyrillic-ext', 'cyrillic', 'latin']) {
          expect(css, `@font-face ${family} ${subset}`).toContain(`${stem}-${subset}-`);
          expect(exists(`./assets/skins/fonts/${stem}-${subset}-${SINGLE_WEIGHT[stem] ?? 'wght'}.woff2`), `файл ${stem} ${subset}`).toBe(true);
        }
        expect(exists(`./assets/skins/fonts/LICENSE-${family.replace(/ /g, '-')}-OFL.txt`), `лицензия ${family}`).toBe(true);
      }
    });

    it('все картинки и шрифты, на которые ссылается index.css в src/assets/skins, существуют (иначе сборка упадёт или образ останется без узора)', () => {
      const css = read('./index.css');
      const urls = [...css.matchAll(/url\('\.\/(assets\/skins\/[^']+)'\)/g)].map((m) => m[1] ?? '');
      expect(urls.length).toBeGreaterThan(20);
      for (const u of new Set(urls)) expect(exists(`./${u}`), u).toBe(true);
    });
  });
});

describe('знак «$»', () => {
  const css = read('./index.css');

  it('классы logo-* берут цвета из переменных акцента (их использует Logo.tsx)', () => {
    for (const k of LOGO_KEYS) {
      expect(css, `.${k}`).toMatch(new RegExp(`\\.${k}\\s*\\{\\s*stop-color:\\s*rgb\\(var\\(--ac-${k}\\)\\);`));
    }
  });

  it('у фиолетового акцента знак — те же цвета, что в статическом значке public/icon.svg (вид по умолчанию не меняется)', () => {
    const svg = read('../public/icon.svg');
    const stops = [...svg.matchAll(/stop-color="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
    const violet = BLOCKS.get('violet') ?? {};
    const [from, to, glyph] = LOGO_KEYS.map((k) => hex(rgb(violet[`ac-${k}`], `--ac-${k}`)));
    // шестизначных цветов в значке три: начало и конец градиента плитки, низ самого значка (белые записаны как #fff)
    expect(stops).toEqual([from, to, glyph]);
  });
});

describe('index.html и таблица ACCENTS', () => {
  it('начальный цвет строки состояния (до запуска скриптов) — фон фиолетового акцента', () => {
    const metas = [...read('../index.html').matchAll(/<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: (light|dark)\)"/g)];
    expect(Object.fromEntries(metas.map((m) => [m[2], m[1]]))).toEqual({ light: ACCENTS[0]?.bar.light, dark: ACCENTS[0]?.bar.dark });
  });
});

describe('цвета денег и состояний (доход, расход, ошибка, предупреждение)', () => {
  const MONEY = ['income', 'expense', 'danger', 'warning'] as const;

  it('заданы темой (светлая, тёмная, «как в системе»), а не акцентом: выбор акцента их не перекрашивает', () => {
    for (const theme of [LIGHT, DARK, SYSTEM_DARK]) for (const k of MONEY) expect(theme[k], k).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
    for (const [id, block] of BLOCKS) for (const k of MONEY) expect(block[k], `${id}: ${k}`).toBeUndefined();
  });

  /** Расстояние между двумя цветами в OKLab (равномерное по восприятию; учитывает светлоту, насыщенность и тон). */
  const oklab = ([r, g, b]: Rgb): [number, number, number] => {
    const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const sCone = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * sCone,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * sCone,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * sCone,
    ];
  };
  const distance = (a: Rgb, b: Rgb): number => {
    const [x, y] = [oklab(a), oklab(b)];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };

  /**
   * Главный цвет акцента не должен сливаться с цветом денег или состояния: иначе кнопка выглядит как «ошибка», а ссылка — как
   * «расход». Совпадения, которые есть сейчас, закреплены здесь явно (акцент выбрал человек, он остаётся): красный ≈ ошибка и расход,
   * оранжевый ≈ предупреждение и ошибка, зелёный и бирюзовый ≈ доход (в светлой теме). Новые готовые акценты, у которых по оттенку
   * сближение неизбежно (малиновый и коралловый ≈ расход и ошибка, персиковый, янтарный и коричневый ≈ предупреждение, изумрудный
   * и мятный ≈ доход), внесены сюда так же. Суммы всегда подписаны знаком («+», «−»)
   * и значком, цвет — не единственный признак. Новый акцент или правка палитры с таким же сближением не пройдут, пока его не
   * внесут сюда; убранное сближение тоже придётся убрать из списка.
   */
  const KNOWN_NEAR: Record<string, readonly string[]> = {
    red: ['danger', 'expense'],
    orange: ['danger', 'warning'],
    green: ['income'],
    teal: ['income'],
    crimson: ['danger', 'expense'],
    coral: ['danger', 'expense'],
    peach: ['warning'],
    amber: ['warning'],
    brown: ['warning'],
    emerald: ['income'],
    mint: ['income'],
  };
  const NEAR_DISTANCE = 0.07;

  it(`главный цвет акцента отличается от цветов денег и состояний не меньше чем на ${NEAR_DISTANCE} (OKLab), кроме известных сближений`, () => {
    const found: Record<string, string[]> = {};
    for (const [id, block] of BLOCKS) {
      const near = new Set<string>();
      for (const [suffix, theme] of [['l', LIGHT], ['d', DARK]] as const) {
        const brand = rgb(block[`ac-brand-${suffix}`], `${id}: brand-${suffix}`);
        for (const k of MONEY) if (distance(brand, rgb(theme[k], k)) < NEAR_DISTANCE) near.add(k);
      }
      if (near.size > 0) found[id] = [...near].sort();
    }
    expect(found).toEqual(Object.fromEntries(Object.entries(KNOWN_NEAR).map(([id, ks]) => [id, [...ks].sort()])));
  });
});

describe('готовые акценты, выпущенные генератором (src/lib/palette.ts)', () => {
  const css = read('./index.css');

  it('блоки между отметками в index.css совпадают с тем, что выпускает генератор (иначе: `npm run gen:accents`)', () => {
    const begin = css.indexOf(GENERATED_BEGIN);
    const end = css.indexOf(GENERATED_END);
    expect(begin, 'нет начальной отметки').toBeGreaterThan(0);
    expect(end, 'нет конечной отметки').toBeGreaterThan(begin);
    expect(css.slice(begin, end + GENERATED_END.length)).toBe(generatedAccentsCss(GENERATED_ACCENTS));
  });

  it('цвета строки браузера, записанные в accentSpecs.ts, совпадают с тем, что считает генератор (иначе: посмотреть вывод `npm run gen:accents -- --bars`)', () => {
    for (const a of GENERATED_ACCENTS) {
      const p = buildPalette(a);
      const hex = (k: 'bg-l' | 'bg-d') => `#${p[k].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
      expect(a.bar, a.id).toEqual({ light: hex('bg-l'), dark: hex('bg-d') });
    }
  });

  it('все описанные генератором акценты есть в ACCENTS (и ни один не описан дважды)', () => {
    const ids = GENERATED_ACCENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(ACCENTS.map((a) => a.id), id).toContain(id);
  });

  it('готовых акцентов много: больше двадцати', () => {
    expect(ACCENTS.length).toBeGreaterThan(20);
  });
});

describe('генератор палитры', () => {
  it('любой оттенок и любая яркость дают читаемую тему: все контрасты из этого файла выполнены', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 360, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (hue, vivid) => {
        expect(paletteProblems(buildPalette({ hue, vivid }))).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });

  it('любой выбранный человеком цвет (#rrggbb) даёт читаемую тему, в том числе чёрный, белый, серый и жёлтый', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#ffff00', '#00ff00', '#ff0000', '#0000ff', '#ff00ff', '#00ffff', '#fde047', '#1e3a8a']) {
      const palette = paletteFromHex(hex);
      expect(palette, hex).not.toBeNull();
      expect(paletteProblems(palette!), hex).toEqual([]);
    }
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffffff }), (n) => {
        const hex = `#${n.toString(16).padStart(6, '0')}`;
        expect(paletteProblems(paletteFromHex(hex)!), hex).toEqual([]);
      }),
      { numRuns: 400 },
    );
  });

  it('палитра задаёт ровно те же переменные, что ручные блоки, и все значения — «R G B» в пределах 0–255', () => {
    const palette = buildPalette({ hue: 200, vivid: 1 });
    expect(Object.keys(palette)).toEqual([...PALETTE_KEYS]);
    expect([...PALETTE_KEYS].sort()).toEqual(Object.keys(BLOCKS.get('violet') ?? {}).map((k) => k.replace(/^ac-/, '')).sort());
    for (const key of PALETTE_KEYS) for (const c of palette[key]) expect(Number.isInteger(c) && c >= 0 && c <= 255, key).toBe(true);
  });

  it('детерминирован: одинаковый вход — одинаковая палитра', () => {
    expect(buildPalette({ hue: 33, vivid: 0.7 })).toEqual(buildPalette({ hue: 33, vivid: 0.7 }));
  });

  it('мусор на входе не ломает: NaN, бесконечность, выход за границы', () => {
    for (const spec of [{ hue: Number.NaN, vivid: Number.NaN }, { hue: Number.POSITIVE_INFINITY, vivid: 5 }, { hue: -720.5, vivid: -3 }]) {
      expect(paletteProblems(buildPalette(spec))).toEqual([]);
    }
  });

  it('серый цвет даёт спокойную палитру, а сочный — яркую: яркость берётся из насыщенности выбранного цвета', () => {
    expect(specFromHex('#808080')?.vivid).toBeLessThan(0.05);
    expect(specFromHex('#ff0000')?.vivid).toBe(1);
    expect(specFromHex('#4f46e5')?.hue).toBeGreaterThan(260);
    expect(specFromHex('#4f46e5')?.hue).toBeLessThan(290);
  });

  it('палитра по фиолетовому цвету близка к ручной фиолетовой палитре приложения (таблица снята с неё)', () => {
    const hand = BLOCKS.get('violet') ?? {};
    const mine = paletteFromHex('#4f46e5')!;
    const parse = (k: string) => (hand[`ac-${k}`] ?? '').split(' ').map(Number);
    for (const key of ['bg-l', 'text-l', 'bg-d', 'surface-d', 'text-d'] as const) {
      const [a, b] = [parse(key), mine[key]];
      for (let i = 0; i < 3; i++) expect(Math.abs((a[i] ?? 0) - (b[i] ?? 0)), `${key}[${i}]`).toBeLessThanOrEqual(12);
    }
  });

  describe('normalizeHex', () => {
    it('принимает #rrggbb, rrggbb и #rgb в любом регистре, с пробелами', () => {
      expect(normalizeHex('#4F46E5')).toBe('#4f46e5');
      expect(normalizeHex(' 4f46e5 ')).toBe('#4f46e5');
      expect(normalizeHex('#f0a')).toBe('#ff00aa');
    });

    it('всё остальное — не цвет', () => {
      for (const bad of ['', '#', '#12', '#12345', '#1234567', 'red', '#gggggg', 'rgb(1,2,3)', '#ff00aa; color: red']) {
        expect(normalizeHex(bad), JSON.stringify(bad)).toBeNull();
        expect(paletteFromHex(bad), JSON.stringify(bad)).toBeNull();
      }
    });
  });
});
