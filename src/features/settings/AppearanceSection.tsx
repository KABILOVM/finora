import { useCallback, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { InfoTip } from '@/components/InfoTip';
import { Button } from '@/components/Button';
import { useHideAmounts } from '@/components/hideAmounts';
import { Icon } from '@/components/Icon';
import { Segmented } from '@/components/Segmented';
import { Switch } from '@/components/Switch';
import { readActiveCustomSkin } from '@/customSkin';
import { paletteFromHex } from '@/lib/palette';
import { CUSTOM_SKIN, isBaseSkin } from '@/skinCore';
import { skinById } from '@/skins';
import { ChipPicker } from '@/components/ChipPicker';
import { autoSeason, isSeasonPref, weatherEffect, type SeasonKind, type SeasonPref, type SnowQuality, type SnowTier } from '@/season/season';
import { isSnowQuality, useSnowQuality } from '@/season/snowQuality';
import { useSnowTierNow } from '@/season/snowTierNow';
import { launchSalute } from '@/season/salute';
import { useFestive } from '@/season/useActiveSeason';
import { useWeatherCode } from '@/season/useWeatherCode';
import { readCustomPalette, saveCustomAccent, useAccentPref, useCustomAccent, useFxPref, useSeasonPref, useSkinPref, useThemePref, type ThemePref } from '@/theme';
import { AccentPicker } from './AccentPicker';
import { SettingsSection } from './SettingsSection';

const OPTIONS = [
  { value: 'light', label: 'Светлая' },
  { value: 'dark', label: 'Тёмная' },
  { value: 'system', label: 'Авто' },
] as const satisfies readonly { value: ThemePref; label: string }[];

const SEASON_OPTIONS = [
  { value: 'auto', label: 'Авто' },
  { value: 'newyear', label: 'Новый год', icon: '🎄' },
  { value: 'winter', label: 'Зима', icon: '❄️' },
  { value: 'spring', label: 'Весна', icon: '🌸' },
  { value: 'summer', label: 'Лето', icon: '☀️' },
  { value: 'autumn', label: 'Осень', icon: '🍂' },
  { value: 'off', label: 'Выкл' },
] as const satisfies readonly { value: SeasonPref; label: string; icon?: string }[];

const SNOW_OPTIONS = [
  { value: 'auto', label: 'Авто' },
  { value: 'lite', label: 'Лёгкий' },
  { value: 'live', label: 'Живой' },
  { value: 'cinema', label: 'Кино' },
] as const satisfies readonly { value: SnowQuality; label: string }[];

const SNOW_TIER_TEXT: Readonly<Record<SnowTier, string>> = { lite: 'Лёгкий', live: 'Живой', cinema: 'Кино' };

/** Что сейчас происходит на экране — для подписи под выбором («Авто» зависит от даты и погоды). */
const SEASON_TEXT: Readonly<Record<SeasonKind, string>> = {
  winter: 'идёт снег',
  newyear: 'новогодний снегопад',
  spring: 'летят лепестки',
  summer: 'солнце и пух одуванчиков',
  autumn: 'падают листья',
  rain: 'идёт дождь',
  downpour: 'льёт ливень с грозой',
  blizzard: 'метель',
};

/**
 * Оформление: тема, образ (строка ведёт на витрину образов), цвет акцента (готовые цвета и «Свой цвет»), живой фон, сезонные
 * эффекты и скрытие сумм.
 * Цвет акцента виден только у «Классики» и «Классики (прежней)»: остальные образы задают цвета сами.
 */
export function AppearanceSection() {
  const [pref, setPref] = useThemePref();
  const [accent, setAccent] = useAccentPref();
  const [skin] = useSkinPref();
  const [fx, setFx] = useFxPref();
  const [season, setSeason] = useSeasonPref();
  const [snow, setSnow] = useSnowQuality();
  const snowNow = useSnowTierNow();
  const festive = useFestive();
  const weather = weatherEffect(useWeatherCode() ?? null);
  const customHex = useCustomAccent();
  // Палитру «своего цвета» строит генератор (он грузится только здесь) и сохраняет вместе с цветом: основному файлу он при запуске не нужен
  const setCustomHex = useCallback((hex: string): boolean => {
    const palette = paletteFromHex(hex);
    return palette !== null && saveCustomAccent(hex, palette);
  }, []);
  // Цвет есть, а палитры для него нет (хранилище почистили частично): досчитываем, пока человек в настройках
  useEffect(() => {
    if (accent === 'custom' && customHex !== null && readCustomPalette(customHex) === null) setCustomHex(customHex);
  }, [accent, customHex, setCustomHex]);
  const { hidden, toggle } = useHideAmounts();
  // у своего образа название хранится вместе с ним
  const skinLabel = skin === CUSTOM_SKIN ? (readActiveCustomSkin()?.name ?? 'Свой образ') : (skinById(skin)?.label ?? 'Классика');
  return (
    <SettingsSection title="Оформление">
      <Segmented ariaLabel="Тема оформления" options={OPTIONS} value={pref} onChange={setPref} />
      <Link
        to="/settings/skins"
        data-testid="skin-current"
        aria-label={`Образ: ${skinLabel}. Выбрать другой`}
        className="press flex min-h-[72px] items-center gap-3 rounded-2xl border border-border bg-surface-2/50 p-3 transition-colors hover:bg-surface-2"
      >
        {/* Плитка в цветах образа, который сейчас стоит на странице. Картинки-значка здесь нет нарочно: картинки образов в офлайн-кэш
            не входят, и без сети «Настройки» запрашивали бы файл, которого нет. Значки образов — на витрине. */}
        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand to-accent text-brand-fg">
          <Icon name="stars" size={24} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-muted">Образ</span>
          <span className="block truncate font-semibold text-text">{skinLabel}</span>
          <span className="block text-sm text-muted">Все образы, поиск и свой образ</span>
        </span>
        <Icon name="chevron" size={18} className="shrink-0 text-muted" />
      </Link>
      {isBaseSkin(skin) ? (
        <AccentPicker value={accent} onChange={setAccent} customHex={customHex} onCustomChange={setCustomHex} />
      ) : (
        <p data-testid="skin-colors-note" className="text-sm text-muted">
          Цвета задаёт образ «{skinLabel}». Выбранный цвет акцента сохранён и вернётся с образом «Классика».
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <p id="fx-label" className="font-medium">
              Живой фон и эффекты
            </p>
            <InfoTip>Сезонные эффекты, а ещё снег, лепестки, огни и другие украшения образов. Выключите, если отвлекают или телефон греется.</InfoTip>
          </div>
        </div>
        <Switch checked={fx} onChange={() => setFx(!fx)} labelledBy="fx-label" />
      </div>
      {/* Сезон — часть эффектов: выключены эффекты — выбирать нечего */}
      {fx && (
        <div className="flex flex-col gap-2">
          <div>
            <div className="flex items-center gap-1">
              <p className="font-medium">Сезонные эффекты</p>
              <InfoTip>
              Зимой идёт снег, весной летят лепестки, летом светит солнце и летит пух, осенью — листья. С 15 декабря по 10 января
              у всех включается Новый год: гирлянда, еловые ветки и салют в полночь; здесь его можно сменить или выключить. Снег, лепестки и листья ложатся на блоки;
              нажмите на блок, чтобы стряхнуть. «Авто» выбирает по дате и по погоде (если в «Погоде» выбран город): дождь — дождь, снегопад — метель.
              </InfoTip>
            </div>
            {season === 'auto' && <p className="text-sm text-muted">Сейчас {SEASON_TEXT[autoSeason(new Date(), weather)]}</p>}
          </div>
          <ChipPicker ariaLabel="Сезонные эффекты" options={SEASON_OPTIONS} value={season} onChange={(v) => isSeasonPref(v) && setSeason(v)} />
          {festive && (
            <Button variant="secondary" className="self-start" onClick={() => launchSalute()}>
              Запустить салют
            </Button>
          )}
        </div>
      )}
      {/* Режим снега: виден при любом сезоне — в «Авто» погода может включить метель в любой момент */}
      {fx && (
        <div className="flex flex-col gap-2">
          <div>
            <div className="flex items-center gap-1">
              <p className="font-medium">Качество снега</p>
              <InfoTip>
                «Лёгкий» бережёт батарею, «Живой» — снег отзывается на палец, «Кино» — объёмный снег с глубиной. «Авто» выбирает по мощности устройства.
              </InfoTip>
            </div>
            <p className="text-sm text-muted">
              {snow === 'auto' && snowNow !== null && `Сейчас — ${SNOW_TIER_TEXT[snowNow]}.`}
              {/* выбран режим, а идёт другой: нет WebGL или он отказал — объясняем, а не молча подменяем */}
              {snow !== 'auto' && snowNow !== null && snowNow !== snow && `Сейчас — ${SNOW_TIER_TEXT[snowNow]}: «${SNOW_TIER_TEXT[snow]}» на этом устройстве не работает.`}
            </p>
          </div>
          <ChipPicker ariaLabel="Качество снега" options={SNOW_OPTIONS} value={snow} onChange={(v) => isSnowQuality(v) && setSnow(v)} />
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <p id="hide-amounts-label" className="font-medium">
              Скрывать суммы
            </p>
            <InfoTip>Точки вместо цифр на всех экранах. Глаз на «Главной» делает то же. Выбор хранится на этом устройстве.</InfoTip>
          </div>
        </div>
        <Switch checked={hidden} onChange={() => toggle()} labelledBy="hide-amounts-label" />
      </div>
    </SettingsSection>
  );
}
