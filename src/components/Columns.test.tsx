import { afterEach, describe, expect, it, vi } from 'vitest';
import { Columns, type ColumnBlock } from './Columns';
import { stubWideScreen } from './__fixtures__/wideScreen';
import { render } from './testUtils';

afterEach(() => vi.unstubAllGlobals());

const block = (id: string, side: ColumnBlock['side']): ColumnBlock => ({ id, side, node: <p data-id={id}>{id}</p> });
const BLOCKS = [block('итог', 'main'), block('темп', 'aside'), block('категории', 'main'), block('дни', 'aside')];
const ids = (root: ParentNode | null) => Array.from(root?.querySelectorAll('[data-id]') ?? []).map((e) => e.textContent);
const col = (side: string) => document.querySelector(`[data-col="${side}"]`);

describe('Columns: один столбец или две колонки', () => {
  it('на телефоне и планшете — один столбец в заданном порядке', () => {
    render(<Columns blocks={BLOCKS} className="стопка" />);
    expect(ids(document.body)).toEqual(['итог', 'темп', 'категории', 'дни']);
    expect(document.querySelector('[data-columns]')).toBeNull();
    expect(document.querySelectorAll('.стопка')).toHaveLength(1);
  });

  it('на компьютере — две колонки, порядок внутри каждой тот же', () => {
    stubWideScreen();
    render(<Columns blocks={BLOCKS} className="стопка" />);
    expect(ids(col('main'))).toEqual(['итог', 'категории']);
    expect(ids(col('aside'))).toEqual(['темп', 'дни']);
    expect(document.querySelectorAll('.стопка')).toHaveLength(2);
  });

  it('блок с пометкой lead открывает свою колонку, а одним столбцом стоит на обычном месте', () => {
    const screen = stubWideScreen(false);
    render(<Columns blocks={[...BLOCKS.slice(0, 3), { ...block('дни', 'aside'), lead: true }]} />);
    expect(ids(document.body)).toEqual(['итог', 'темп', 'категории', 'дни']);
    screen.set(true);
    expect(ids(col('aside'))).toEqual(['дни', 'темп']);
    expect(ids(col('main'))).toEqual(['итог', 'категории']);
  });

  it('все блоки одной стороны — второй, пустой колонки нет', () => {
    stubWideScreen();
    render(<Columns blocks={BLOCKS.filter((b) => b.side === 'main')} />);
    expect(ids(document.body)).toEqual(['итог', 'категории']);
    expect(document.querySelector('[data-columns]')).toBeNull();
  });

  it('окно сузили и расширили — раскладка меняется сразу', () => {
    const screen = stubWideScreen(false);
    render(<Columns blocks={BLOCKS} />);
    expect(col('aside')).toBeNull();
    screen.set(true);
    expect(ids(col('aside'))).toEqual(['темп', 'дни']);
    screen.set(false);
    expect(col('aside')).toBeNull();
    expect(ids(document.body)).toEqual(['итог', 'темп', 'категории', 'дни']);
  });
});
