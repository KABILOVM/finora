import { describe, expect, it, vi } from 'vitest';
import { TextInput } from './Field';
import { InfoTip } from './InfoTip';
import { Sheet } from './Sheet';
import { render, screen, user } from './testUtils';
import { ToggleRow } from './ToggleRow';

const tip = () => document.querySelector('[data-testid="info-tip"]');
const button = () => screen.getByRole('button', { name: 'Пояснение' });

describe('InfoTip: длинный текст под значком «i»', () => {
  it('закрыт — текст есть только для программ чтения; нажатие открывает, тап в любое место закрывает', async () => {
    render(<InfoTip>Как это считается</InfoTip>);
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(button().getAttribute('aria-describedby')!)?.textContent).toBe('Как это считается');
    expect(tip()).toBeNull();
    await user.click(button());
    expect(tip()?.textContent).toBe('Как это считается');
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    await user.click(tip()!);
    expect(tip()).toBeNull();
  });

  it('Esc закрывает подсказку, но не окно под ней', async () => {
    const onClose = vi.fn();
    render(
      <Sheet open onClose={onClose} title="Окно" info="Про окно">
        <input aria-label="Поле" />
      </Sheet>,
    );
    expect(document.activeElement).not.toBe(button());
    await user.click(button());
    expect(tip()?.textContent).toBe('Про окно');
    await user.keyboard('{Escape}');
    expect(tip()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('у переключателя «i» лежит рядом, а не внутри: нажатие на него ничего не переключает', async () => {
    const onChange = vi.fn();
    render(<ToggleRow label="Напоминать" info="Когда напомним" checked={false} onChange={onChange} />);
    const sw = screen.getByRole('switch', { name: 'Напоминать' });
    expect(sw.contains(button())).toBe(false);
    await user.click(button());
    await user.click(tip()!);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('поле ссылается и на короткую подсказку, и на пояснение; название поля не меняется', () => {
    render(<TextInput label="Курс" hint="например 10,9" info="Откуда берётся курс" />);
    const ids = screen.getByRole('textbox', { name: 'Курс' }).getAttribute('aria-describedby')!.split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual(['например 10,9', 'Откуда берётся курс']);
  });
});
