import { lazy, Suspense, useEffect, useRef } from 'react';
import { isDark } from '../engine';
import { useSalute, watchMidnight } from '../salute';
import { corner, garland } from './garland';

const Fireworks = lazy(() => import('./Fireworks'));

/**
 * Новогоднее убранство наверху страницы: гирлянда с цветными лампами и заснеженные еловые ветки с шарами в углах. Висит под шапкой (на
 * компьютере — у верхнего края, справа от меню) и уезжает вместе со страницей. Всё нарисовано один раз; переливаются лампы сменой
 * прозрачности четырёх слоёв. На «Главной» его нет: там
 * гирлянда висит на самой карточке «Всего» (HeroGarland.tsx). Здесь же — салют: по кнопке и в новогоднюю полночь.
 */
export default function FestiveDecor() {
  const ref = useRef<HTMLDivElement | null>(null);
  const salute = useSalute();
  useEffect(() => watchMidnight(), []);
  useEffect(() => {
    const host = ref.current;
    const main = document.getElementById('main');
    if (!host || !main) return undefined;
    let key = '';
    const paint = () => {
      const wide = window.matchMedia?.('(min-width: 768px)').matches ?? false;
      // левый край колонки страницы: на компьютере слева меню
      const column = main.parentElement?.getBoundingClientRect();
      const left = wide && column ? Math.round(column.left + parseFloat(getComputedStyle(main.parentElement!).paddingLeft || '0')) : 0;
      const right = document.documentElement.clientWidth;
      const top = wide ? 0 : Math.round(main.getBoundingClientRect().top + window.scrollY);
      const dark = isDark();
      const next = [left, right, top, dark].join();
      if (next === key || right - left < 200) return;
      key = next;
      host.replaceChildren();
      garland(host, left, top, right - left, dark);
      const k = wide ? 1.5 : 0.84;
      corner(host, 'left', left, top, k, dark);
      corner(host, 'right', right, top, k, dark);
    };
    paint();
    // шапка меняет высоту между страницами
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(paint);
    ro?.observe(main);
    const header = document.querySelector('header');
    if (header) ro?.observe(header);
    window.addEventListener('resize', paint);
    window.addEventListener('finora-theme-change', paint);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', paint);
      window.removeEventListener('finora-theme-change', paint);
    };
  }, []);
  return (
    <>
      <div ref={ref} />
      {salute && (
        <Suspense fallback={null}>
          <Fireworks key={salute.id} salute={salute} />
        </Suspense>
      )}
    </>
  );
}
