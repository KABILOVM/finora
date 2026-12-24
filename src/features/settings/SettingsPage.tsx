import { useEffect, useState, type ReactNode } from 'react';
import { Glyph } from '@/components/Glyph';
import { Link, useSearchParams } from 'react-router-dom';
import { Card } from '@/components/Card';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { PrivacySheet } from '@/features/about/PrivacySheet';
import { HOME_EDIT_LINK } from '@/features/home/layout/editLink';
import { RELEASES } from '@/features/whatsnew/releases';
import { WhatsNewSheet } from '@/features/whatsnew/WhatsNewSheet';
import { useSyncEnabled, useSyncStatus } from '@/sync/syncContext';
import { version } from '../../../package.json';
import { AppearanceSection } from './AppearanceSection';
import { NavBarSection } from './NavBarSection';
import { AccountSection } from './AccountSection';
import { AppLockSection } from './AppLockSection';
import { BackupSection } from './BackupSection';
import { ClaudeSection } from '@/features/claude/ClaudeSection';
import { CurrencySection } from './CurrencySection';
import { RatesSection } from './RatesSection';
import { RemindersSection } from './RemindersSection';
import { SyncSection } from './SyncSection';
import { PACK_CREDITS_TEXT } from '@/skinIconPacks/credits';

/** Сообщает о синхронизации только когда с ней что-то не так; в обычной жизни она идёт сама и статус виден в шапке. */
function SyncProblems() {
  const enabled = useSyncEnabled();
  const status = useSyncStatus();
  const broken = status.quarantined > 0 || status.phase === 'auth-required' || status.phase === 'error';
  return enabled && broken ? <SyncSection /> : null;
}

/** Блок настроек с адресом: `/settings?section=security` прокручивает страницу к нему. */
function Block({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={`settings-${id}`} className="scroll-mt-[calc(4rem+env(safe-area-inset-top))] md:scroll-mt-4">
      {children}
    </div>
  );
}

/** Адреса блоков в `?section=`. */
export const SETTINGS_BLOCKS = ['account', 'security', 'accounting', 'data', 'appearance', 'menu', 'about'] as const;

/**
 * Настройки: только то, чем человек пользуется. Блоки по порядку: аккаунт → безопасность и уведомления → учёт (валюта, курсы) →
 * данные (копия) → оформление (и вход в настройку главного экрана) → нижнее меню → о приложении. Синхронизация показывается сверху только когда с ней что-то не так.
 */
export default function SettingsPage() {
  const [news, setNews] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const latest = RELEASES[0];
  const [params] = useSearchParams();
  const wanted = params.get('section');
  useEffect(() => {
    if (!wanted || !(SETTINGS_BLOCKS as readonly string[]).includes(wanted)) return;
    document.getElementById(`settings-${wanted}`)?.scrollIntoView?.({ block: 'start' });
  }, [wanted]);
  return (
    <>
      <PageHeader title="Настройки" />

      <SyncProblems />

      <Block id="account">
        <AccountSection />
      </Block>

      <Block id="security">
        <AppLockSection />
        <RemindersSection />
      </Block>

      <Block id="accounting">
        <CurrencySection />
        <RatesSection />
      </Block>

      <Block id="data">
        <ClaudeSection />
        <BackupSection />
      </Block>

      <Block id="appearance">
        <AppearanceSection />
        {/* Настройка главной — отдельный экран (на главной, #/?edit=1): здесь только вход в него */}
        <Card padding="none" className="mb-6">
          <Link
            {...HOME_EDIT_LINK}
            data-testid="settings-home-edit"
            className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left transition-colors hover:bg-surface-2 active:bg-border/60"
          >
            <Glyph value="i:home" color="#7c3aed" size={40} />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-medium">Главный экран</span>
              <span className="block text-sm text-muted">Какие блоки показывать, их порядок и ширина</span>
            </span>
            <Icon name="chevron" size={18} className="shrink-0 text-muted" />
          </Link>
        </Card>
      </Block>

      <Block id="menu">
        <NavBarSection />
      </Block>

      <Block id="about">
        <Card padding="none" className="mb-6">
          <ul className="divide-y divide-border">
            {latest && (
              <li>
                <button
                  type="button"
                  onClick={() => setNews(true)}
                  className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left transition-colors hover:bg-surface-2 active:bg-border/60"
                >
                  <Glyph value="i:stars" color="#d97706" size={40} />
                  <span className="min-w-0 flex-1 text-base font-medium">Что нового</span>
                  <Icon name="chevron" size={18} className="shrink-0 text-muted" />
                </button>
              </li>
            )}
            <li>
              <button
                type="button"
                onClick={() => setPrivacy(true)}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-4 py-2 text-left transition-colors hover:bg-surface-2 active:bg-border/60"
              >
                <Glyph value="i:lock" color="#4f46e5" size={40} />
                <span className="min-w-0 flex-1 text-base font-medium">Конфиденциальность и условия</span>
                <Icon name="chevron" size={18} className="shrink-0 text-muted" />
              </button>
            </li>
          </ul>
        </Card>
        <p className="pb-2 text-center text-xs text-muted">
          Sumoima {version} · Иконки: Solar (CC BY 4.0), Lucide (ISC) · Шрифт: Onest (SIL OFL)
        </p>
        <p className="pb-2 text-center text-xs text-muted">
          Значки образов: {PACK_CREDITS_TEXT}
        </p>
      </Block>

      {news && latest && <WhatsNewSheet releases={[latest]} onClose={() => setNews(false)} />}
      {privacy && <PrivacySheet onClose={() => setPrivacy(false)} />}

    </>
  );
}
