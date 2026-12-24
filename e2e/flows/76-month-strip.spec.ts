import { addTx, dismissToasts, expect, goSection, isPhone, money, norm, openApp, shot, test } from '../helpers';
import type { Locator, Page } from '@playwright/test';

/** «Сегодня» закреплено: 15 октября 2026. */
const NOW = new Date('2026-10-15T09:00:00Z');

const strip = (page: Page): Locator => page.getByTestId('monthly-strip');
const line = (page: Page): Locator => page.getByTestId('monthly-selected');
const summary = (page: Page): Locator => page.getByTestId('analytics-summary');
const month = (page: Page, name: string): Locator => page.getByRole('group', { name: 'Месяцы' }).getByRole('button', { name });
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};
/** Виден ли столбец месяца в ленте целиком. */
const inStrip = async (page: Page, name: string) => {
  const s = await box(strip(page));
  const m = await box(month(page, name));
  return m.x >= s.x - 1 && m.x + m.width <= s.x + s.width + 1;
};

async function seed(page: Page) {
  await page.clock.install({ time: NOW });
  await openApp(page);
  await addTx(page, { amount: '120', category: 'Еда', note: 'обед' });
  await addTx(page, { amount: '200', category: 'Продукты', note: 'базар', date: '2026-09-20' });
  await addTx(page, { amount: '340', category: 'Транспорт', note: 'билеты', date: '2026-08-11' });
  await addTx(page, { amount: '75', category: 'Еда', note: 'кафе', date: '2025-12-05' });
  await dismissToasts(page);
  await goSection(page, 'Аналитика');
  await expect(line(page)).toContainText('Октябрь 2026');
}

test('палец листает месяцы: числа под графиком меняются на ходу, экран — когда лента остановилась; график под пальцем не прыгает', async ({ page }, testInfo) => {
  test.skip(!isPhone(page), 'касания — только на телефоне');
  await seed(page);
  // как в Safari: там браузер сам не удерживает страницу на месте, когда блоки выше меняют высоту
  await page.evaluate(() => document.documentElement.style.setProperty('overflow-anchor', 'none'));
  await strip(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = await box(strip(page));
  const col = b.width / 6;
  const y = b.y + 60;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });

  // тянем вправо на два месяца, как страницу назад
  const from = b.x + col;
  await touch('touchStart', from);
  for (let i = 1; i <= 12; i++) await touch('touchMove', from + 15 + (i / 12) * 2 * col);
  await expect(line(page)).toContainText('Август 2026');
  expect(norm(await line(page).innerText())).toMatch(money('340 с.'));
  await page.clock.runFor(500);
  await expect(summary(page), 'палец ещё на ленте').toContainText('Расходы за октябрь 2026');
  await shot(page, '76-strip-swipe', testInfo);
  await touch('touchEnd');
  await expect
    .poll(async () => {
      await page.clock.runFor(100);
      return summary(page).innerText();
    })
    .toContain('Расходы за август 2026');
  await expect(page).toHaveURL(/#\/analytics\?month=2026-08$/);
  await expect(month(page, 'Август 2026')).toHaveAttribute('aria-pressed', 'true');
  // выше пропала карточка «Темп трат», но график остался там же, где был под пальцем
  await expect.poll(async () => Math.abs((await box(strip(page))).y - b.y)).toBeLessThan(2);
  // лента доехала ровно до месяца, и соседи с обеих сторон на виду
  await expect.poll(async () => Math.abs((await box(month(page, 'Август 2026'))).x - b.x - 4 * col)).toBeLessThan(2);
  for (const name of ['Апрель 2026', 'Июль 2026', 'Август 2026', 'Сентябрь 2026']) expect(await inStrip(page, name), name).toBe(true);
});

test('нажатие на соседний месяц: он встаёт под подсветку, более поздние остаются; давние месяцы — в той же ленте', async ({ page }, testInfo) => {
  await seed(page);
  await strip(page).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const mark = (await box(month(page, 'Октябрь 2026'))).x;
  const top = (await box(strip(page))).y;
  await month(page, 'Сентябрь 2026').click();
  await expect(summary(page)).toContainText('Расходы за сентябрь 2026');
  await expect(line(page)).toContainText('Сентябрь 2026');
  await expect.poll(async () => Math.abs((await box(month(page, 'Сентябрь 2026'))).x - mark)).toBeLessThan(2);
  expect(await inStrip(page, 'Октябрь 2026')).toBe(true);
  expect(Math.abs((await box(strip(page))).y - top), 'график уехал с места').toBeLessThan(2);
  // столбик — тоже кнопка: попасть можно не только в подпись
  const aug = await box(month(page, 'Август 2026'));
  await page.mouse.click(aug.x + aug.width / 2, aug.y + 20);
  await expect(line(page)).toContainText('Август 2026');
  await shot(page, '76-strip-tap', testInfo);
  // с клавиатуры — до самой первой операции
  await month(page, 'Август 2026').focus();
  await page.keyboard.press('Home');
  await expect(summary(page)).toContainText('Расходы за декабрь 2025');
  await expect(month(page, 'Декабрь 2025')).toBeFocused();
  await expect(month(page, 'Декабрь 2025'), 'рамку фокуса обрезает край ленты').toHaveCSS('outline-offset', '-2px');
  await expect.poll(async () => Math.abs((await box(month(page, 'Декабрь 2025'))).x - mark)).toBeLessThan(2);
});

test('узкий экран: месяцы не уже 44 px, страница не ездит вбок, поворот не меняет месяц', async ({ page }) => {
  await seed(page);
  await month(page, 'Сентябрь 2026').click();
  await expect(line(page)).toContainText('Сентябрь 2026');
  for (const width of [320, 844, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await expect.poll(async () => {
      const [m, s] = [await box(month(page, 'Сентябрь 2026')), await box(strip(page))];
      return Math.abs(m.x - s.x - (s.width * 4) / 6);
    }).toBeLessThan(2);
    expect((await box(month(page, 'Сентябрь 2026'))).width).toBeGreaterThanOrEqual(43.9);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.clock.runFor(500);
    await expect(line(page)).toContainText('Сентябрь 2026');
    await expect(page).toHaveURL(/month=2026-09$/);
  }
});
