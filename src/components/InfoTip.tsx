import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';

export interface InfoTipProps {
  /** Сам текст пояснения. Без ссылок и кнопок: тап в любое место закрывает подсказку. */
  children: ReactNode;
  /** id текста: на него может ссылаться aria-describedby поля. */
  id?: string;
  className?: string;
}

const MARGIN = 12;
const GAP = 8;

/**
 * Значок «i»: длинное пояснение открывается нажатием у самого значка, а не занимает место на экране. Текст всегда есть в разметке
 * для программ чтения с экрана. Подсказка рисуется поверх всего (и поверх окон), закрывается тапом в любое место, Esc и прокруткой.
 * Под «i» прячем только «как это устроено»: суммы, ошибки, предупреждения и последствия удаления остаются на виду.
 */
export function InfoTip({ children, id, className }: InfoTipProps) {
  const auto = useId();
  const textId = id ?? auto;
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    const el = bubble.current;
    const at = button.current?.getBoundingClientRect();
    if (!open || !el || !at) return;
    const left = Math.min(at.left + at.width / 2 - 28, window.innerWidth - MARGIN - el.offsetWidth);
    const below = at.bottom + GAP;
    const fits = below + el.offsetHeight + MARGIN <= window.innerHeight;
    el.style.left = `${Math.max(MARGIN, left)}px`;
    el.style.top = `${fits ? below : Math.max(MARGIN, at.top - GAP - el.offsetHeight)}px`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // в фазе перехвата: раньше окна, иначе Esc закрыл бы и его
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={button}
        type="button"
        data-info=""
        aria-label="Пояснение"
        aria-expanded={open}
        aria-describedby={textId}
        onClick={() => setOpen((v) => !v)}
        // Сама кнопка 44×44, но места в строке занимает 28×20: отрицательные отступы не дают ей раздвинуть подпись
        className={cn('press -mx-2 -my-3 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full', className)}
      >
        <span className={cn('flex h-7 w-7 items-center justify-center rounded-full transition-colors', open ? 'bg-brand/10 text-brand' : 'text-muted')}>
          <Icon name="info" size={18} />
        </span>
      </button>
      <span id={textId} className="sr-only">
        {children}
      </span>
      {open &&
        createPortal(
          // Прозрачный слой ловит тап: он закрывает подсказку и не достаётся тому, что под ней
          <div
            aria-hidden="true"
            data-testid="info-tip"
            className="fixed inset-0 z-[90]"
            onClick={(e) => {
              e.stopPropagation();
              close();
            }}
          >
            <div
              ref={bubble}
              className="fixed w-max max-w-[min(20rem,calc(100vw-1.5rem))] whitespace-pre-line rounded-2xl border border-border bg-surface px-4 py-3 text-sm leading-relaxed text-text shadow-float motion-safe:animate-pop-in"
            >
              {children}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
