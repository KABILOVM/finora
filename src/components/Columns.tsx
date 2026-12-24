import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

/**
 * Две колонки на экране компьютера. От этой ширины рядом с боковой панелью встают две карточки не уже телефонных; планшет и
 * телефон остаются с одним столбцом. То же число — в правиле `[data-wide]` (index.css), которое расширяет саму страницу.
 */
const WIDE_QUERY = '(min-width: 1280px)';

const list = () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY) : null);
const subscribe = (cb: () => void): (() => void) => {
  const mq = list();
  mq?.addEventListener?.('change', cb);
  return () => mq?.removeEventListener?.('change', cb);
};

/** Экран широкий: блоки встают в две колонки. Меняется сразу, когда окно сужают и расширяют. */
export function useWideScreen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => list()?.matches ?? false,
    () => false,
  );
}

/** Сторона блока на широком экране: main — левая колонка, aside — правая. */
export type ColumnSide = 'main' | 'aside';

export interface ColumnBlock {
  id: string;
  side: ColumnSide;
  /** На широком экране — первым в своей колонке, где бы блок ни стоял одним столбцом. */
  lead?: boolean;
  node: ReactNode;
}

export interface ColumnsProps {
  /** Блоки в том порядке, в каком они идут одним столбцом; внутри колонок порядок тот же (кроме `lead`). Пустые места (условие не выполнено) пропускаются. */
  blocks: readonly (ColumnBlock | false | null | undefined)[];
  /** Классы столбца (и каждой из двух колонок): отступы, появление. */
  className?: string;
}

/**
 * Карточки страницы: одним столбцом, а на широком экране — двумя независимыми колонками (высота соседей не выравнивается, дыр
 * нет). Блоки одной колонки и в разметке стоят подряд: табуляция и скринридер идут сверху вниз, как глаз. Все блоки достались
 * одной стороне — остаётся один столбец.
 */
export function Columns({ blocks: all, className }: ColumnsProps) {
  const wide = useWideScreen();
  const blocks = all.filter((b): b is ColumnBlock => Boolean(b));
  const of = (side: ColumnSide) => {
    const own = blocks.filter((b) => b.side === side);
    return [...own.filter((b) => b.lead), ...own.filter((b) => !b.lead)];
  };
  const main = of('main');
  const aside = of('aside');
  const stack = (items: readonly ColumnBlock[]) => items.map((b) => <Fragment key={b.id}>{b.node}</Fragment>);
  if (!wide || main.length === 0 || aside.length === 0) return <div className={className}>{stack(blocks)}</div>;
  return (
    <div data-columns className="grid grid-cols-2 items-start gap-5">
      <div data-col="main" className={cn('min-w-0', className)}>
        {stack(main)}
      </div>
      <div data-col="aside" className={cn('min-w-0', className)}>
        {stack(aside)}
      </div>
    </div>
  );
}
