import type { Page } from '@playwright/test';
import { SECTIONS } from '../../src/app/sections';
import { expect, isPhone, openApp, shot, test } from '../helpers';

/** Видимый заголовок страницы, если он не помещается: обрезан многоточием или ушёл за две строки. */
const cutTitle = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const h = document.querySelector<HTMLElement>('#main h1');
    if (!h) return 'заголовка нет';
    if (h.clientWidth <= 1) return null; // заголовок только для скринридера («Главная»)
    return h.scrollWidth > h.clientWidth || h.scrollHeight > h.clientHeight + 1 ? h.textContent : null;
  });

test('самый узкий телефон: заголовки разделов видны целиком', async ({ page }, testInfo) => {
  test.skip(!isPhone(page), 'на компьютере заголовку места хватает');
  await page.setViewportSize({ width: 320, height: 700 });
  await openApp(page);
  const cut: string[] = [];
  for (const path of [...SECTIONS.map((s) => s.path), '/more', '/templates', '/?edit=1']) {
    await page.goto(`/#${path}`);
    // кнопки появляются вместе с данными: раздел готов, когда надписи «Загрузка…» нет
    await expect(page.locator('#main h1').first()).toBeAttached();
    await expect(page.locator('#main').getByText('Загрузка…')).toHaveCount(0);
    const title = await cutTitle(page);
    if (title) cut.push(`${path}: ${title}`);
    if (path === '/wallets') await shot(page, 'wallets-320', testInfo);
  }
  expect(cut).toEqual([]);
});

test('«Ещё»: в рядах карточек нет пустых мест, сколько бы разделов ни было в группе', async ({ page }, testInfo) => {
  await openApp(page, '/more');
  for (const width of [320, 390, 700]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('#main ul > li').first()).toBeVisible();
    const holes = await page.evaluate(() =>
      [...document.querySelectorAll('#main section')].flatMap((section) => {
        const list = section.querySelector('ul')!;
        const rows = new Map<number, { right: number; bottoms: number[] }>();
        for (const li of list.children) {
          const r = li.getBoundingClientRect();
          const row = rows.get(Math.round(r.top)) ?? { right: 0, bottoms: [] };
          rows.set(Math.round(r.top), { right: Math.max(row.right, r.right), bottoms: [...row.bottoms, r.bottom] });
        }
        const edge = list.getBoundingClientRect().right;
        return [...rows.values()].filter((r) => edge - r.right > 1).map((r) => `${section.querySelector('h2')?.textContent}: ${Math.round(edge - r.right)} px`);
      }),
    );
    expect(holes, `ширина ${width}`).toEqual([]);
    await shot(page, `more-${width}`, testInfo);
  }
});
