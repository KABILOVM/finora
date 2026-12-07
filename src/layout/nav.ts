import { useLocation, type Location } from 'react-router-dom';
import { DEFAULT_BAR, MORE_PATH, MORE_TITLE, SECTIONS, type Section, type SectionGroup } from '@/app/sections';
import type { IconName } from '@/components/Icon';
import type { IsoDate, TxKind } from '@/domain/types';
import type { TxPrefill } from '@/features/transactions/prefill';

export interface NavItem {
  to: string;
  /** Единственное название раздела (src/app/sections.ts) — и в нижней панели, и в боковой. */
  label: string;
  icon: IconName;
  group: SectionGroup | 'more';
  /** Активен только при точном совпадении пути (для «/»). */
  end?: boolean;
  /** Пункт подсвечен и на этих разделах (и их вложенных адресах) в нижней панели; по умолчанию только на своём. */
  phoneActiveOn?: readonly string[];
  /** То же для боковой панели. */
  sideActiveOn?: readonly string[];
}

const toItem = (s: Section): NavItem => ({
  to: s.path,
  label: s.title,
  icon: s.icon,
  group: s.group,
  ...(s.path === '/' ? { end: true } : {}),
});

/** Разделы, которые на телефоне лежат за пунктом «Ещё» (`bar` — id разделов нижней панели): там он остаётся подсвеченным. */
export function moreSections(bar: readonly string[]): string[] {
  return [MORE_PATH, ...SECTIONS.filter((s) => !bar.includes(s.id)).map((s) => s.path)];
}

/**
 * Нижняя панель телефона: три раздела (`bar` — их id по порядку, свои или по умолчанию) и «Ещё». «+» (добавить операцию)
 * вставляется между вторым и третьим пунктом, поэтому пунктов ровно четыре.
 */
export function phoneItems(bar: readonly string[]): NavItem[] {
  const chosen = bar.map((id) => SECTIONS.find((s) => s.id === id)).filter((s): s is Section => s !== undefined);
  return [...chosen.map(toItem), { to: MORE_PATH, label: MORE_TITLE, icon: 'more', group: 'more', phoneActiveOn: moreSections(bar) }];
}

/** Панель по умолчанию (Главная, Операции, Аналитика, Ещё) и разделы за её «Ещё». */
export const MORE_SECTIONS: readonly string[] = moreSections(DEFAULT_BAR);
export const PHONE_ITEMS: readonly NavItem[] = phoneItems(DEFAULT_BAR);

/**
 * Боковая панель ПК: группы из реестра. Основная (без заголовка) сверху, потом «Деньги», «Планирование», «Инструменты»; «Настройки»
 * внизу под чертой. Пункта «Ещё» на ПК нет; все разделы реестра — отдельные пункты.
 */
export const SIDE_ITEMS: readonly NavItem[] = SECTIONS.map(toItem);

/** Путь без хвостовых «/» и в нижнем регистре (маршруты регистр не различают, подсветка тоже). */
const normalize = (path: string): string => path.toLowerCase().replace(/\/+$/, '') || '/';

/** Путь равен разделу или лежит внутри него (/settings/categories внутри /settings). */
export function isInSection(pathname: string, section: string): boolean {
  const p = normalize(pathname);
  const s = normalize(section);
  return s === '/' ? p === '/' : p === s || p.startsWith(`${s}/`);
}

/** Подсвечен ли пункт на этой странице. `surface` — где рисуем: нижняя панель телефона или боковая ПК. */
export function isNavActive(item: NavItem, pathname: string, surface: 'phone' | 'side'): boolean {
  const extra = surface === 'phone' ? item.phoneActiveOn : item.sideActiveOn;
  if (extra) return extra.some((s) => isInSection(pathname, s));
  if (item.end) return normalize(pathname) === normalize(item.to);
  return isInSection(pathname, item.to);
}

export const ADD_PATH = '/add';
export const ADD_LABEL = 'Добавить операцию';

export interface AddLinkProps {
  to: string;
  /** Страница, поверх которой откроется шит: после закрытия возвращаемся на неё. */
  state: { background: Location; kind?: TxKind; walletId?: string; prefill?: TxPrefill; date?: IsoDate };
}

/** Свойства для <Link {...useAddLink()}>: шит «Новая операция» открывается поверх текущей страницы. */
export function useAddLink(kind?: TxKind, walletId?: string, date?: IsoDate, prefill?: TxPrefill): AddLinkProps {
  const location = useLocation();
  return {
    to: ADD_PATH,
    state: { background: location, ...(kind ? { kind } : {}), ...(walletId ? { walletId } : {}), ...(date ? { date } : {}), ...(prefill ? { prefill } : {}) },
  };
}
