import type { ChipOption } from '@/components/ChipPicker';
import { Glyph } from '@/components/Glyph';
import { cn } from '@/lib/cn';

export const QUICK_CATEGORIES_LABEL = 'Частые категории';

/**
 * Полоска частых категорий над суммой: одно нажатие выбирает категорию, повторное — снимает. Полный список, поиск и подкатегории
 * остаются за плиткой «Категория», она же показывает выбранное название.
 * Экран ниже 791px — только значки, ниже 601px полоски нет: цифры важнее.
 * На компьютере полоску пальцем не прокрутить, поэтому там семь категорий во всю ширину.
 */
export function QuickCategories({
  options,
  value,
  onChange,
  hidden = false,
}: {
  options: readonly ChipOption[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** Поверх открыт список: полоска не видна и не нажимается, но место держит — форма не прыгает. */
  hidden?: boolean;
}) {
  if (options.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={QUICK_CATEGORIES_LABEL}
      aria-hidden={hidden || undefined}
      className={cn('scroll-x-quiet -mx-5 flex gap-1 overscroll-x-contain px-5 [@media(max-height:600px)]:hidden', hidden && 'invisible')}
    >
      {options.map((o) => {
        const on = o.value === value;
        const name = o.sub ? `${o.sub} › ${o.label}` : o.label;
        return (
          <button
            key={o.value}
            type="button"
            aria-label={name}
            aria-pressed={on}
            title={name}
            onClick={() => onChange(on ? null : o.value)}
            className={cn(
              'flex min-h-[44px] w-[4.25rem] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 py-1 transition-colors [@media(max-height:790px)]:w-11 [@media(max-height:790px)]:py-0 md:w-auto md:max-w-[4.25rem] md:shrink md:flex-1 md:[&:nth-child(n+8)]:hidden',
              on ? 'border-brand bg-brand/10 text-brand' : 'border-transparent text-muted hover:bg-surface-2 active:bg-surface-2',
            )}
          >
            <Glyph value={o.icon ?? '🏷️'} {...(o.color ? { color: o.color } : {})} size={32} />
            <span className="w-full truncate text-center text-xs font-semibold [@media(max-height:790px)]:hidden">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
