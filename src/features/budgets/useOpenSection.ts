import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Разделы экрана «Бюджеты» в `?to=`: ссылки с «Главной» на цели и траты в день ведут сразу к ним, они ниже лимитов. */
export const BUDGET_SECTIONS = ['goals', 'daily'] as const;
export type BudgetSection = (typeof BUDGET_SECTIONS)[number];

/** id обёртки раздела на странице. */
export const sectionId = (s: BudgetSection): string => `budgets-${s}`;

/** Столько следим за высотой страницы: разделы выше досчитываются и сдвигают нужный вниз (Safari место сам не держит). */
const SETTLE_MS = 1500;
const USER_EVENTS = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const;

/** Прокручивает к разделу из `?to=` и убирает параметр, чтобы «Назад» и обновление не прокручивали снова. Тронули экран — больше не двигаем. */
export function useOpenSection(ready: boolean): void {
  const [params, setParams] = useSearchParams();
  const wanted = params.get('to');
  const [target, setTarget] = useState<BudgetSection | null>(null);

  useEffect(() => {
    if (wanted === null) return;
    setTarget(BUDGET_SECTIONS.find((s) => s === wanted) ?? null);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('to');
        return next;
      },
      { replace: true },
    );
  }, [wanted, setParams]);

  useEffect(() => {
    const el = target === null || !ready ? null : document.getElementById(sectionId(target));
    if (!el) return;
    // в тестовой среде (jsdom) нет ни scrollIntoView, ни ResizeObserver
    const go = () => el.scrollIntoView?.({ block: 'start' });
    const observer = typeof ResizeObserver === 'undefined' || !el.parentElement ? null : new ResizeObserver(go);
    const stop = () => {
      observer?.disconnect();
      window.clearTimeout(timer);
      for (const e of USER_EVENTS) window.removeEventListener(e, stop);
    };
    const timer = window.setTimeout(stop, SETTLE_MS);
    for (const e of USER_EVENTS) window.addEventListener(e, stop, { passive: true });
    go();
    if (el.parentElement) observer?.observe(el.parentElement);
    return stop;
  }, [target, ready]);
}
