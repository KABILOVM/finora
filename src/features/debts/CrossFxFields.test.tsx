import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/components/testUtils';
import { CrossFxFields } from './CrossFxFields';
import type { CrossFx } from './useCrossFx';

const fx = (over: Partial<CrossFx> = {}): CrossFx => ({
  state: { debtMinor: 10_000, walletMinor: 115_000, rate: 11.5 },
  rateStatus: 'ok',
  rateText: '11,5',
  edit: vi.fn(),
  setRateText: vi.fn(),
  resolve: vi.fn(),
  ...over,
});

describe('CrossFxFields', () => {
  it('три поля: сумма в валюте долга, списание, курс', () => {
    render(<CrossFxFields debtCurrency="USD" walletCurrency="TJS" fx={fx()} />);
    expect(screen.getByRole('textbox', { name: /Сумма в \$/ })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /Спишется, с\./ })).toBeTruthy();
    const rate = screen.getByRole('textbox', { name: /Курс: сколько с\. за 1 \$/ }) as HTMLInputElement;
    expect(rate.value).toBe('11,5');
  });

  it('курса нет: предупреждение и поле курса доступно', () => {
    render(<CrossFxFields debtCurrency="USD" walletCurrency="KZT" fx={fx({ rateStatus: 'missing', rateText: '', state: { debtMinor: 10_000, walletMinor: null, rate: null } })} />);
    expect(screen.getByText(/Курса \$ → ₸ пока нет/)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /Курс: сколько ₸ за 1 \$/ })).toBeTruthy();
  });

  it('hideDebtAmount: сумма в валюте долга скрыта, списание и курс на месте', () => {
    render(<CrossFxFields debtCurrency="USD" walletCurrency="TJS" fx={fx()} hideDebtAmount />);
    expect(screen.queryByRole('textbox', { name: /Сумма в \$/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: /Спишется, с\./ })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: /Курс: сколько с\. за 1 \$/ })).toBeTruthy();
  });

  it('курс устарел: предупреждение', () => {
    render(<CrossFxFields debtCurrency="USD" walletCurrency="TJS" fx={fx({ rateStatus: 'stale' })} />);
    expect(screen.getByText(/Курс устарел/)).toBeTruthy();
  });

  it('ошибка показывается под полем курса', () => {
    render(<CrossFxFields debtCurrency="USD" walletCurrency="TJS" fx={fx()} error="Курс — число больше нуля" />);
    expect(screen.getByText('Курс — число больше нуля')).toBeTruthy();
  });
});
