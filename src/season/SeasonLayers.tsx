import { useEffect, useRef } from 'react';
import { isDark, startSeason } from './engine';
import { paintSquall, startGlass, startStorm } from './moods';
import { useSnowQuality } from './snowQuality';
import { SEASON_PRESETS } from './presets';
import type { SeasonKind } from './season';

/** Пустой слой, который наполняет код из moods.ts; при смене темы или ширины экрана наполняется заново. */
function Mood({ className, start }: { className: string; start: (host: HTMLElement, dark: boolean) => () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const run = useRef(start);
  run.current = start;
  useEffect(() => {
    const host = ref.current;
    if (!host) return undefined;
    let width = window.innerWidth;
    let dark = isDark();
    let stop = run.current(host, dark);
    const again = (force: boolean) => {
      if (!force && window.innerWidth === width && isDark() === dark) return;
      width = window.innerWidth;
      dark = isDark();
      stop();
      stop = run.current(host, dark);
    };
    // адресная строка телефона меняет только высоту: из-за неё не перерисовываем
    const onResize = () => again(false);
    const onTheme = () => again(true);
    window.addEventListener('resize', onResize);
    window.addEventListener('finora-theme-change', onTheme);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('finora-theme-change', onTheme);
      stop();
    };
  }, []);
  return <div ref={ref} className={className} />;
}

/**
 * Слои сезонных эффектов: неподвижный во весь экран, где летят частицы, пустой слой в координатах страницы, куда engine.ts кладёт
 * то, что лежит на блоках, и «настроение» поверх страницы — солнце и жара летом, пелена и капли на стекле в дождь, молнии в ливень,
 * порывы и позёмка в метель (оформление — в look.css, «Сезонные эффекты»; рисунки — в moods.ts). Здесь только запуск и остановка
 * вместе с компонентом.
 */
export default function SeasonLayers({ season }: { season: SeasonKind }) {
  const sky = useRef<HTMLDivElement | null>(null);
  const ground = useRef<HTMLDivElement | null>(null);
  // режим снега (Настройки → Оформление): сменили — снег перезапускается в новом режиме
  const [quality] = useSnowQuality();
  useEffect(() => (sky.current && ground.current ? startSeason(sky.current, ground.current, season, quality) : undefined), [season, quality]);
  const mood = SEASON_PRESETS[season].mood;
  return (
    <>
      {mood === 'heat' && (
        <div className="season-heat">
          <div className="season-heat-rays" />
          <div className="season-heat-sun" />
          <div className="season-heat-ground" />
          <div className="season-heat-wave" />
          <div className="season-heat-wave" />
          {/* блики объектива на линии от солнца через середину экрана */}
          <div className="season-flare">
            <i />
            <i />
            <i />
            <i />
          </div>
        </div>
      )}
      {mood === 'mist' && <div className="season-mist" />}
      {mood === 'storm' && (
        <>
          <div className="season-mist season-mist-storm" />
          <Mood className="season-storm" start={startStorm} />
        </>
      )}
      {(mood === 'mist' || mood === 'storm') && <Mood key={mood} className="season-glass" start={(host, dark) => startGlass(host, dark, mood === 'storm')} />}
      {mood === 'blow' && (
        <div className="season-blow">
          <div className="season-gust" />
          <div className="season-gust" />
          <div className="season-gust" />
          <Mood className="season-squall" start={(host, dark) => paintSquall(host, dark, 5)} />
          <Mood className="season-squall season-squall-low" start={(host, dark) => paintSquall(host, dark, 9)} />
        </div>
      )}
      <div ref={sky} className="season-sky" />
      <div ref={ground} className="season-ground" />
    </>
  );
}
