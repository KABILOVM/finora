import { Suspense, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Spinner } from '@/components/Button';
import { Logo } from '@/components/Logo';
import { Wordmark } from '@/components/Wordmark';
import { useOnline } from '@/components/OnlineBadge';
import { cn } from '@/lib/cn';
import { HideAmountsProvider } from '@/components/hideAmounts';
import { SceneHost } from '@/scene/SceneHost';
import { SeasonHost } from '@/season/SeasonHost';
import { BottomNav } from './BottomNav';
import { SectionBoundary } from './SectionBoundary';
import { SideNav } from './SideNav';

/** Крутилка, пока подгружается код страницы (навигация при этом остаётся на месте). */
export function PageFallback() {
  return (
    <div className="flex justify-center py-16 text-muted" role="status" aria-label="Загрузка">
      <Spinner size={28} />
    </div>
  );
}

export interface AppShellProps {
  /** Индикаторы состояния (синхронизация, сеть): в шапке телефона и внизу боковой панели ПК. */
  status?: ReactNode;
}

/**
 * Каркас экрана. Телефон (< 768px): шапка сверху + контент + нижняя панель.
 * Планшет и ПК (≥ 768px): боковая панель слева, контент по центру шириной до 48rem (не растягивается на весь экран).
 * Подсказка «как установить» показывается не здесь, а только на «Главной» (см. features/home).
 */
export function AppShell({ status }: AppShellProps) {
  const online = useOnline();
  const { pathname } = useLocation();
  return (
    <HideAmountsProvider>
    <div className="min-h-dvh">
      <SceneHost />
      <SeasonHost />
      <SideNav status={status} />
      <div className="md:pl-64">
        {/* HashRouter: обычная ссылка #main заменила бы адрес страницы, поэтому фокус переводим сами */}
        <a
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('main')?.focus();
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:text-brand focus:shadow-float"
        >
          К содержимому
        </a>
        <div className="sticky top-0 z-20 bg-bg/55 pt-[env(safe-area-inset-top)] backdrop-blur-xl md:hidden">
          {/* Знак и слово «Sumoima» — только на «Главной»; на остальных экранах шапка тоньше, слева место под «Назад» самой страницы.
              Тема переключается в «Настройки → Оформление» (на ПК — кнопкой в боковой панели). */}
          <div className={cn('flex items-center gap-2 px-4', pathname === '/' ? 'min-h-[52px] justify-between' : 'min-h-[40px] justify-end')}>
            {pathname === '/' && (
              <div className="flex shrink-0 items-center gap-2">
                <span className="brand-logo">
                  <Logo size={28} />
                </span>
                {/* Без сети на узком экране слово «Sumoima» уступает место индикаторам: они должны уместиться в одну строку. */}
                <Wordmark className={cn('text-lg', !online && 'max-[419px]:sr-only')} />
              </div>
            )}
            {status && <div className="header-status flex min-w-0 items-center gap-1">{status}</div>}
          </div>
        </div>
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto w-full max-w-3xl px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-2 md:px-8 md:pb-12 md:pt-8"
        >
          {/* key — по пути страницы: при переходе новая страница плавно «всплывает», а граница сбоя раздела начинает с чистого листа */}
          <div key={pathname} className="animate-rise">
            <SectionBoundary>
              <Suspense fallback={<PageFallback />}>
                <Outlet />
              </Suspense>
            </SectionBoundary>
          </div>
        </main>
      </div>
      <BottomNav />
    </div>
    </HideAmountsProvider>
  );
}
