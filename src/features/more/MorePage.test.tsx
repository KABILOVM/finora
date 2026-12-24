import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { moreGroups, SECTIONS } from '@/app/sections';
import { render, screen } from '@/components/testUtils';
import type { AttentionItem } from '@/features/home/attention';
import MorePage from './MorePage';
import { tileShare } from './tileShare';

let attention: AttentionItem[] | undefined;
vi.mock('@/features/home/useAttention', () => ({ useAttention: () => attention }));

const show = (items?: AttentionItem[]) => {
  attention = items;
  return render(
    <MemoryRouter>
      <MorePage />
    </MemoryRouter>,
  );
};

/** Ссылки-плитки разделов (без ссылки на настройку меню внизу). */
const tiles = () => screen.getAllByRole('link').filter((a) => a.closest('li'));

describe('MorePage', () => {
  it('внизу — вход в настройку нижнего меню', () => {
    show();
    expect(screen.getByRole('link', { name: 'Настроить нижнее меню' }).getAttribute('href')).toBe('/settings?section=menu');
  });


  it('единственный h1 «Ещё»; четыре группы со своими заголовками, пункты в порядке реестра', () => {
    show();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Ещё' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Деньги', 'Планирование', 'Инструменты', 'Приложение']);
    expect(tiles().map((a) => a.getAttribute('href'))).toEqual([
      '/wallets',
      '/debts',
      '/categories',
      '/budgets',
      '/recurring',
      '/trips',
      '/shopping',
      '/products',
      '/rates',
      '/weather',
      '/import',
      '/settings',
    ]);
  });

  it('в «Ещё» ровно то, чего нет в нижней панели', () => {
    show();
    const inMore = moreGroups().flatMap((g) => g.items.map((s) => s.path));
    expect(inMore).toEqual(SECTIONS.filter((s) => !s.bottomBar).map((s) => s.path));
    expect(inMore).not.toContain('/analytics');
    expect(tiles()).toHaveLength(inMore.length);
  });

  it('свои кнопки внизу: вынесенные разделы из «Ещё» уходят, убранная «Главная» появляется', () => {
    localStorage.setItem('finora-nav-bar', 'wallets,debts,budgets');
    try {
      show();
      const hrefs = tiles().map((a) => a.getAttribute('href'));
      expect(hrefs).not.toContain('/wallets');
      expect(hrefs).toContain('/');
      expect(hrefs).toContain('/analytics');
      expect(screen.getByRole('heading', { level: 2, name: 'Основное' })).toBeTruthy();
    } finally {
      localStorage.clear();
    }
  });

  it('имя ссылки — название раздела, без поясняющих строк и статусов', () => {
    show([{ id: 'debts', kind: 'debt', text: 'Просрочено долгов: 3', to: '/debts', tone: 'danger' }]);
    for (const s of SECTIONS.filter((x) => !x.bottomBar)) {
      const a = screen.getByRole('link', { name: s.title });
      expect(a.getAttribute('aria-describedby')).toBeNull();
    }
  });

  it('статус стоит в своей строке — под названием раздела — и не меняет имя ссылки; для долга и накоплений адреса ведут в свой раздел', () => {
    show([
      { id: 'debts', kind: 'debt', text: 'Долг просрочен: Рустам', to: '/debts/abc', tone: 'danger' },
      { id: 'payments', kind: 'payment', text: 'Просрочен платёж: Аренда', to: '/recurring', tone: 'danger' },
      { id: 'budgets', kind: 'budget', text: 'Лимит превышен: Еда', to: '/budgets', tone: 'warning' },
      { id: 'saving', kind: 'saving', text: 'Пора отложить: Отпуск', to: '/wallets', tone: 'warning' },
    ]);
    const rowOf = (title: string) => screen.getByRole('link', { name: title }).closest('li') as HTMLElement;
    expect(rowOf('Долги').textContent).toContain('Долг просрочен: Рустам'); // /debts/<id> → «Долги»
    expect(rowOf('Регулярные платежи').textContent).toContain('Просрочен платёж: Аренда');
    expect(rowOf('Бюджеты').textContent).toContain('Лимит превышен: Еда');
    expect(rowOf('Кошельки').textContent).toContain('Пора отложить: Отпуск');
    // у остальных строк статуса нет, имя ссылки — только название
    expect(rowOf('Покупки').textContent).toBe('Покупки');
    expect(screen.getByRole('link', { name: 'Долги' }).textContent).toBe('Долги');
    // статус не налезает на соседей: он обычный текст в потоке, не абсолютный слой
    expect(screen.getByText('Долг просрочен: Рустам').className).not.toContain('absolute');
  });

  it('неполный ряд занят целиком: в две колонки последняя нечётная карточка во всю ширину, в три — остаток делит ряд', () => {
    // сколько из шести долей ряда занимает каждая карточка группы: на телефоне и на широком экране
    const shares = (n: number) => Array.from({ length: n }, (_, i) => tileShare(i, n));
    expect(shares(1)).toEqual([{ phone: 6, wide: 6 }]);
    expect(shares(2)).toEqual([{ phone: 3, wide: 3 }, { phone: 3, wide: 3 }]);
    expect(shares(3).map((s) => s.phone)).toEqual([3, 3, 6]);
    expect(shares(3).map((s) => s.wide)).toEqual([2, 2, 2]);
    expect(shares(4).map((s) => s.wide)).toEqual([2, 2, 2, 6]);
    expect(shares(5).map((s) => s.phone)).toEqual([3, 3, 3, 3, 6]);
    expect(shares(5).map((s) => s.wide)).toEqual([2, 2, 2, 3, 3]);
  });

  it('данные ещё читаются — статусов нет, список на месте', () => {
    show(undefined);
    expect(tiles()).toHaveLength(12);
  });
});
