import { afterEach, describe, expect, it } from 'vitest';
import { render, screen, user } from '@/components/testUtils';
import { readBar } from '@/layout/navBar';
import { NavBarSection } from './NavBarSection';

afterEach(() => localStorage.clear());

const slot = (n: number) => screen.getAllByRole('button').find((b) => b.getAttribute('aria-label')?.startsWith(`Кнопка ${n}:`)) as HTMLElement;
const choose = async (n: number, title: string) => {
  await user.click(slot(n));
  await user.click(screen.getByRole('option', { name: title }));
};

describe('Настройки → «Нижнее меню»', () => {
  it('три кнопки по умолчанию — Главная, Операции, Аналитика; «Как было» не видно', () => {
    render(<NavBarSection />);
    expect(screen.getByRole('heading', { name: 'Нижнее меню' })).toBeTruthy();
    expect([1, 2, 3].map((n) => slot(n).getAttribute('aria-label'))).toEqual(['Кнопка 1: Главная', 'Кнопка 2: Операции', 'Кнопка 3: Аналитика']);
    expect(screen.queryByRole('button', { name: 'Как было' })).toBeNull();
  });

  it('раздел на кнопку — запоминается; уже стоящий на другой кнопке меняется с ней местами', async () => {
    render(<NavBarSection />);
    await choose(2, 'Кошельки');
    expect(readBar()).toEqual(['home', 'wallets', 'analytics']);
    expect(slot(2).getAttribute('aria-label')).toBe('Кнопка 2: Кошельки');
    await choose(3, 'Главная');
    expect(readBar()).toEqual(['analytics', 'wallets', 'home']);
  });

  it('«Как было» возвращает кнопки по умолчанию', async () => {
    localStorage.setItem('finora-nav-bar', 'wallets,debts,budgets');
    render(<NavBarSection />);
    await user.click(screen.getByRole('button', { name: 'Как было' }));
    expect(readBar()).toEqual(['home', 'transactions', 'analytics']);
    expect(localStorage.getItem('finora-nav-bar')).toBeNull();
  });
});
