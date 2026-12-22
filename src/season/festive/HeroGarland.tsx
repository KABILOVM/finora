import { useEffect, useRef } from 'react';
import { corner, garland } from './garland';

/**
 * Гирлянда и еловые веточки по верхнему краю карточки «Всего». Лежат под текстом карточки, поэтому суммы не закрывают. Карточка тёмная
 * в обеих темах, поэтому и рисунок один.
 */
export default function HeroGarland() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = ref.current;
    const card = host?.closest<HTMLElement>('.skin-hero');
    if (!host || !card) return undefined;
    let width = 0;
    const paint = () => {
      const w = card.clientWidth;
      if (w === width || w < 200) return;
      width = w;
      host.replaceChildren();
      garland(host, 0, 0, w, true);
      const k = w > 560 ? 0.95 : 0.66;
      corner(host, 'left', 0, 0, k, true);
      corner(host, 'right', w, 0, k, true);
    };
    paint();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(paint);
    ro?.observe(card);
    return () => ro?.disconnect();
  }, []);
  return <div ref={ref} />;
}
