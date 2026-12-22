import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@/components/testUtils';
import { SceneHost } from '@/scene/SceneHost';
import { readSeasonPref, saveFxPref, saveSeasonPref, saveSkinPref } from '@/theme';
import { launchSalute } from './salute';
import { readSnowQuality, saveSnowQuality } from './snowQuality';
import { SeasonHost } from './SeasonHost';

// погода берётся из хранилища города; здесь её подставляет тест
const weather = vi.hoisted(() => ({ code: null as number | null | undefined }));
// движок снега в jsdom всё равно не запускается (нет Web Animations); здесь проверяем только, с чем его зовут
const engine = vi.hoisted(() => ({ startSeason: vi.fn(() => () => undefined), isDark: () => false }));
vi.mock('./engine', () => engine);
vi.mock('./useWeatherCode', () => ({ useWeatherCode: () => weather.code }));
// холст частиц образа здесь не проверяется: только его место, чтобы дождаться ленивой загрузки
vi.mock('@/scene/SceneCanvas', () => ({ default: () => <i data-scene-canvas="" /> }));

const html = document.documentElement;
const reset = () => {
  weather.code = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
  for (const a of ['data-skin', 'data-look', 'data-fx', 'data-scene', 'data-shape', 'data-material', 'data-nav', 'data-hero', 'data-motion', 'style']) html.removeAttribute(a);
  document.head.innerHTML = '';
};
// Слой сезона и холст образа грузятся лениво (React.lazy). Пусть они загрузятся один раз заранее и внутри act: иначе загрузка
// закончится посреди синхронных тестов или уже после файла, React разбудит подвисшие отрисовки вне act, и vitest упадёт на логе
// после закрытия воркера.
beforeAll(async () => {
  reset();
  saveSeasonPref('winter');
  const season = render(<SeasonHost />);
  await waitFor(() => expect(document.querySelector('.season-sky')).not.toBeNull());
  season.unmount();
  saveSeasonPref('off');
  saveSkinPref('christmas');
  const scene = render(<SceneHost />);
  await waitFor(() => expect(document.querySelector('[data-scene-canvas]')).not.toBeNull());
  scene.unmount();
  reset();
});
/** «Сегодня» — 18 ноября 2026: осень. */
beforeEach(() => {
  reset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-18T12:00:00'));
});
afterEach(reset);

const layer = () => document.querySelector('[data-season-layer]');
const sceneLayer = () => document.querySelector('[data-scene-layer]');

describe('выбор сезонных эффектов хранится на устройстве', () => {
  it('по умолчанию «Авто»; выбор запоминается; испорченное значение — снова «Авто»', () => {
    expect(readSeasonPref()).toBe('auto');
    act(() => saveSeasonPref('winter'));
    expect(readSeasonPref()).toBe('winter');
    expect(localStorage.getItem('finora-season')).toBe('winter');
    act(() => saveSeasonPref('off'));
    expect(readSeasonPref()).toBe('off');
    act(() => saveSeasonPref('auto'));
    expect(localStorage.getItem('finora-season')).toBeNull();
    localStorage.setItem('finora-season', 'метель');
    expect(readSeasonPref()).toBe('auto');
  });
});

describe('Новый год включается у всех', () => {
  const at = (iso: string) => vi.setSystemTime(new Date(`${iso}T12:00:00`));

  it('прежний выбор на праздники уступает «Авто», а после них возвращается', () => {
    for (const pref of ['off', 'winter'] as const) {
      at('2026-11-18');
      act(() => saveSeasonPref(pref));
      at('2026-12-14');
      expect(readSeasonPref(), pref).toBe(pref);
      for (const day of ['2026-12-15', '2027-01-10']) {
        at(day);
        expect(readSeasonPref(), `${pref} ${day}`).toBe('auto');
      }
      at('2027-01-11');
      expect(readSeasonPref(), pref).toBe(pref);
    }
  });

  it('выбор, сделанный в праздники, действует до их конца; на следующий год праздник снова включается', () => {
    at('2026-12-20');
    act(() => saveSeasonPref('off'));
    expect(readSeasonPref()).toBe('off');
    at('2027-01-05');
    expect(readSeasonPref()).toBe('off');
    at('2027-12-20');
    expect(readSeasonPref()).toBe('auto');
  });

  it('на экране: у выключившего эффекты осенью 22 декабря идёт новогодний снег', () => {
    act(() => saveSkinPref('classic'));
    act(() => saveSeasonPref('off'));
    at('2026-12-22');
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('newyear');
    expect(document.querySelector('.festive')).not.toBeNull();
    act(() => saveSeasonPref('off'));
    expect(layer()).toBeNull();
    expect(document.querySelector('.festive')).toBeNull();
  });
});

describe('режим снега хранится на устройстве', () => {
  it('по умолчанию «Авто»; выбор запоминается; «Авто» удаляет запись; испорченное значение — снова «Авто»', () => {
    expect(readSnowQuality()).toBe('auto');
    act(() => saveSnowQuality('cinema'));
    expect(readSnowQuality()).toBe('cinema');
    expect(localStorage.getItem('finora-snow')).toBe('cinema');
    act(() => saveSnowQuality('auto'));
    expect(localStorage.getItem('finora-snow')).toBeNull();
    localStorage.setItem('finora-snow', 'ultra');
    expect(readSnowQuality()).toBe('auto');
  });
});

describe('режим снега доходит до движка', () => {
  it('смена режима в настройках перезапускает снег в новом режиме', async () => {
    const start = engine.startSeason;
    start.mockClear();
    act(() => saveSkinPref('classic'));
    act(() => saveSeasonPref('winter'));
    render(<SeasonHost />);
    // дата в этих тестах заморожена, а waitFor считает время по дате: ждём ленивую загрузку слоя сами
    const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
    await flush();
    expect(start).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'winter', 'auto');
    act(() => saveSnowQuality('live'));
    await flush();
    expect(start).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), 'winter', 'live');
  });
});

describe('слой сезонных эффектов', () => {
  it('у «Классики» слой есть, сезон — по дате; он украшение (aria-hidden)', () => {
    act(() => saveSkinPref('classic'));
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('autumn');
    expect(layer()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('человек выбрал сезон — слой меняется сразу; «Выкл» — слоя нет', () => {
    act(() => saveSkinPref('classic'));
    render(<SeasonHost />);
    act(() => saveSeasonPref('winter'));
    expect(layer()?.getAttribute('data-season-layer')).toBe('winter');
    act(() => saveSeasonPref('off'));
    expect(layer()).toBeNull();
    act(() => saveSeasonPref('auto'));
    expect(layer()?.getAttribute('data-season-layer')).toBe('autumn');
  });

  it('эффекты выключены или у устройства «уменьшить движение» — слоя нет', () => {
    act(() => saveSkinPref('classic'));
    const view = render(<SeasonHost />);
    act(() => saveFxPref(false));
    expect(layer()).toBeNull();
    act(() => saveFxPref(true));
    expect(layer()).not.toBeNull();
    view.unmount();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    render(<SeasonHost />);
    expect(layer()).toBeNull();
  });

  it('образ со своими частицами другого рода: при «Авто» сезонного слоя нет, частицы образа остаются', () => {
    act(() => saveSkinPref('christmas')); // у «Нового года» свой снег, а на дворе осень
    render(
      <>
        <SceneHost />
        <SeasonHost />
      </>,
    );
    expect(layer()).toBeNull();
    expect(sceneLayer()?.getAttribute('data-scene-layer')).toBe('snow');
  });

  it('сезон заменяет частицы образа: летает что-то одно', () => {
    act(() => saveSkinPref('christmas'));
    render(
      <>
        <SceneHost />
        <SeasonHost />
      </>,
    );
    act(() => saveSeasonPref('winter'));
    expect(layer()?.getAttribute('data-season-layer')).toBe('winter');
    expect(sceneLayer()).toBeNull();
    act(() => saveSeasonPref('auto'));
    expect(layer()).toBeNull();
    expect(sceneLayer()).not.toBeNull();
  });

  it('зимой «Авто» сам заменяет снег образа сезонным: он ложится на блоки', () => {
    vi.setSystemTime(new Date('2027-01-20T12:00:00'));
    act(() => saveSkinPref('christmas'));
    render(
      <>
        <SceneHost />
        <SeasonHost />
      </>,
    );
    expect(layer()?.getAttribute('data-season-layer')).toBe('winter');
    expect(sceneLayer()).toBeNull();
  });

  it('Новый год: по дате — новогодний снег, слой гирлянды с первого кадра; в дождь остаётся; другой сезон его убирает', () => {
    vi.setSystemTime(new Date('2026-12-22T12:00:00'));
    act(() => saveSkinPref('classic'));
    const view = render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('newyear');
    expect(document.querySelector('.festive')).not.toBeNull();
    view.unmount();
    expect(document.querySelector('.festive')).toBeNull();

    weather.code = 63;
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('rain');
    expect(document.querySelector('.festive')).not.toBeNull();
    act(() => saveSeasonPref('winter'));
    expect(document.querySelector('.festive')).toBeNull();
  });

  it('салют по кнопке — окно, которое закрывается', async () => {
    vi.setSystemTime(new Date('2026-12-22T12:00:00'));
    render(<SeasonHost />);
    act(() => launchSalute());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Салют' })).not.toBeNull());
    act(() => screen.getByRole('button', { name: 'Закрыть' }).click());
    expect(screen.queryByRole('dialog', { name: 'Салют' })).toBeNull();
  });

  it('летом поверх страницы жара: свечение солнца и волны марева; в другие сезоны её нет', async () => {
    act(() => saveSkinPref('classic'));
    act(() => saveSeasonPref('summer'));
    render(<SeasonHost />);
    // код слоя грузится отдельным файлом
    await waitFor(() => expect(document.querySelector('.season-heat')).not.toBeNull());
    expect(document.querySelector('.season-heat-sun')).not.toBeNull();
    expect(document.querySelectorAll('.season-heat-wave').length).toBeGreaterThanOrEqual(2);
    act(() => saveSeasonPref('winter'));
    expect(document.querySelector('.season-heat')).toBeNull();
    act(() => saveSeasonPref('summer'));
    expect(document.querySelector('.season-heat')).not.toBeNull();
  });

  it('«Авто»: дождливая погода — дождь с пеленой, метель — метель с порывами; ясно — снова сезон по дате', async () => {
    act(() => saveSkinPref('classic'));
    weather.code = 63; // дождь
    const view = render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('rain');
    await waitFor(() => expect(document.querySelector('.season-mist')).not.toBeNull());
    expect(document.querySelector('.season-heat')).toBeNull();
    view.unmount();

    weather.code = 75; // сильный снег
    const second = render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('blizzard');
    await waitFor(() => expect(document.querySelectorAll('.season-gust').length).toBeGreaterThanOrEqual(2));
    second.unmount();

    weather.code = 0; // ясно
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('autumn');
  });

  it('«Авто»: пока погода читается, ничего не мигает; выбранный вручную сезон ждать не нужно', () => {
    act(() => saveSkinPref('classic'));
    weather.code = undefined; // ещё читается
    const view = render(<SeasonHost />);
    expect(layer()).toBeNull();
    view.unmount();
    act(() => saveSeasonPref('winter'));
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('winter');
  });

  it('сезон, выбранный вручную, погодой не перебивается', () => {
    act(() => saveSkinPref('classic'));
    act(() => saveSeasonPref('summer'));
    weather.code = 65;
    render(<SeasonHost />);
    expect(layer()?.getAttribute('data-season-layer')).toBe('summer');
  });

  it('фон образа, нарисованный в CSS (сетка, огни), остаётся вместе с сезоном', () => {
    act(() => saveSkinPref('cyber'));
    render(
      <>
        <SceneHost />
        <SeasonHost />
      </>,
    );
    expect(sceneLayer()?.getAttribute('data-scene-layer')).toBe('grid');
    expect(layer()?.getAttribute('data-season-layer')).toBe('autumn');
  });
});
