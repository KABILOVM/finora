import { addTx, createWallet, dismissToasts, expect, goSection, homeTotal, isPhone, money, norm, openApp, sheet, shot, test } from '../helpers';
import type { Locator, Page } from '@playwright/test';

/** «Сегодня» закреплено: 15 октября 2026. */
const NOW = new Date('2026-10-15T09:00:00Z');

const chart = (page: Page): Locator => page.getByRole('slider', { name: 'Остаток по дням' });
const label = (page: Page): Locator => page.getByTestId('home-total-label');
const amount = async (page: Page): Promise<string> => norm(await page.getByTestId('home-total-amount').innerText());
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
};
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('палец ведёт по графику «Всего»: сумма и день меняются, отпустили — вернулся сегодняшний итог; меню блока не открывается', async ({ page }, testInfo) => {
  test.skip(!isPhone(page), 'касания — только на телефоне');
  await page.clock.install({ time: NOW });
  await openApp(page);
  await addTx(page, { kind: 'income', amount: '900', category: 'Зарплата', wallet: 'Наличные' });
  await dismissToasts(page);
  await expect(label(page)).toHaveText('Всего');
  await expect.poll(() => amount(page)).toMatch(money('900 с.'));

  await chart(page).scrollIntoViewIfNeeded();
  const b = await box(chart(page));
  expect(b.height, 'по графику удобно попасть пальцем').toBeGreaterThanOrEqual(44);
  const y = b.y + b.height / 2;
  const eye = homeTotal(page).getByRole('button', { name: 'Скрыть суммы' });
  const eyeX = (await box(eye)).x;
  const netWidth = (await box(page.getByTestId('home-flow-net'))).width;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  await touch('touchStart', b.x + b.width - 2);
  await expect(label(page)).toHaveText('Сегодня');
  await touch('touchMove', b.x + b.width / 2);
  await touch('touchMove', b.x + 4);
  await expect(label(page)).toHaveText('чт, 1 окт');
  expect(await amount(page)).toMatch(money('0 с.'));
  await expect(page.getByTestId('scrub-dot')).toBeVisible();
  // подпись дня длиннее слова «Всего», но карточка под пальцем не «прыгает»
  expect((await box(eye)).x, 'кнопка «глаз» сдвинулась').toBe(eyeX);
  expect((await box(page.getByTestId('home-flow-net'))).width, '«За месяц» сжалось').toBe(netWidth);
  await shot(page, '75-hero-scrub', testInfo);
  await page.clock.runFor(800); // держим дольше «долгого нажатия»
  await touch('touchEnd');
  await page.clock.runFor(2000);
  await expect(label(page)).toHaveText('Всего');
  expect(await amount(page)).toMatch(money('900 с.'));
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('палец вверх по графику прокручивает страницу, как и раньше, а выбранный день сбрасывается', async ({ page }) => {
  test.skip(!isPhone(page), 'касания — только на телефоне');
  await openApp(page);
  await addTx(page, { kind: 'income', amount: '900', category: 'Зарплата', wallet: 'Наличные' });
  await dismissToasts(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const b = await box(chart(page));
  const x = b.x + b.width / 2;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  const from = b.y + b.height / 2;
  await touch('touchStart', from);
  for (let i = 1; i <= 8; i++) await touch('touchMove', from - i * 20);
  await expect.poll(() => page.evaluate(() => window.scrollY), { message: 'страница прокрутилась' }).toBeGreaterThan(60);
  await expect(label(page)).toHaveText('Всего');
  await touch('touchEnd');
});

test('компьютер: график не заходит под предупреждение о курсе, «+» в «Добавить операцию» не сжат, наведение показывает день', async ({ page }, testInfo) => {
  test.skip(isPhone(page), 'проверка для широкого экрана');
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page);
  await createWallet(page, { name: 'Доллары', currency: 'USD', opening: '650' });
  await addTx(page, { kind: 'income', amount: '900', category: 'Зарплата', wallet: 'Наличные' });
  await dismissToasts(page);
  await goSection(page, 'Главная');

  const plus = await box(page.getByRole('link', { name: 'Добавить операцию' }).locator('svg'));
  expect(plus.width, 'значок «+» сжался').toBeGreaterThanOrEqual(20);

  const notice = await box(homeTotal(page).getByRole('button', { name: /^Не вошло в итог/ }));
  const spark = await box(chart(page));
  expect(notice.y + notice.height, 'предупреждение закрывает график').toBeLessThanOrEqual(spark.y);
  // линия рисуется внутри своего места, а не выше него
  const line = await box(homeTotal(page).locator('.spark-line'));
  expect(line.y).toBeGreaterThanOrEqual(notice.y + notice.height);

  await page.mouse.move(spark.x + 3, spark.y + spark.height / 2);
  await expect(label(page)).toHaveText('чт, 1 окт');
  await shot(page, '75-hero-desktop', testInfo);
  await page.mouse.move(5, 5);
  await expect(label(page)).toHaveText('Всего');
});

for (const [width, font] of [[320, 100], [390, 130]] as const) {
  test(`«Бюджеты» с целью на ${width}px и шрифте ${font}%: страница не едет вбок`, async ({ page }, testInfo) => {
    test.skip(!isPhone(page), 'проверка только для узкого экрана');
    await page.setViewportSize({ width, height: 700 });
    await openApp(page);
    await addTx(page, { kind: 'income', amount: '5000', category: 'Зарплата', wallet: 'Наличные' });
    await dismissToasts(page);
    await goSection(page, 'Бюджеты');
    await page.getByRole('button', { name: 'Поставить цель', exact: true }).click();
    const dlg = sheet(page, 'Новая цель');
    await dlg.getByRole('textbox', { name: 'Название' }).fill('Отпуск');
    await dlg.getByRole('textbox', { name: /^Сколько накопить/ }).fill('3000');
    await dlg.getByRole('button', { name: 'Через 3 месяца' }).click();
    await dlg.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(dlg).toBeHidden();
    await dismissToasts(page);
    await expect(page.getByTestId('goal-plan')).toBeVisible();
    // через свойство, а не <style>: встроенные стили запрещает CSP приложения
    await page.evaluate((f) => document.documentElement.style.setProperty('font-size', `${f}%`, 'important'), font);
    await page.getByText('Расчёт примерный').scrollIntoViewIfNeeded();
    await shot(page, `75-budgets-${width}-${font}`, testInfo);
    expect(await overflowX(page)).toBeLessThanOrEqual(0);
  });
}
