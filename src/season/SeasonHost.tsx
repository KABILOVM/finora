import { lazy, Suspense } from 'react';
import { useActiveSeason, useFestive } from './useActiveSeason';

// Рисование сезона (частицы, сугробы, иней) нужно не каждому и не всегда: его код грузится отдельным файлом
const SeasonLayers = lazy(() => import('./SeasonLayers'));
// Гирлянда с ветками и салют — только в новогоднее время
const FestiveDecor = lazy(() => import('./festive/FestiveDecor'));

/**
 * Сезонные эффекты поверх содержимого страницы: зимой снег, весной лепестки, летом солнце и пух, осенью листья, а в дождь и снегопад —
 * дождь и метель (src/season/season.ts выбирает эффект по настройке, дате и погоде). Частицы ложатся на блоки и стряхиваются
 * нажатием (src/season/engine.ts). Слоя нет, если человек выключил эффекты или сезон (Настройки → Оформление) либо у устройства
 * включено «уменьшить движение». Слой не принимает касаний, скрыт от скринридера и лежит под шапкой, меню и окнами.
 * В новогоднее время к этому добавляются гирлянда, еловые ветки и салют (festive/).
 */
export function SeasonHost() {
  const season = useActiveSeason();
  const festive = useFestive();
  return (
    <>
      {season !== null && (
        <div aria-hidden="true" className="season" data-season-layer={season}>
          <Suspense fallback={null}>
            <SeasonLayers season={season} />
          </Suspense>
        </div>
      )}
      {festive && (
        // сам слой есть с первого кадра: по нему look.css оставляет место под гирлянду, и страница не прыгает, когда она загрузится
        <div aria-hidden="true" className="festive">
          <Suspense fallback={null}>
            <FestiveDecor />
          </Suspense>
        </div>
      )}
    </>
  );
}
