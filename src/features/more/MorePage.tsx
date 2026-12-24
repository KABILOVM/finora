import { Link } from 'react-router-dom';
import { moreGroups, type Section } from '@/app/sections';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { SectionHeader } from '@/components/SectionHeader';
import { cn } from '@/lib/cn';
import { useAttention } from '@/features/home/useAttention';
import { useNavBar } from '@/layout/navBar';
import type { AttentionItem } from '@/features/home/attention';
import { tileShare, type TileShare } from './tileShare';

/** Строка статуса справа — это текст из «Требует внимания» на «Главной»: тот же источник, те же слова. */
function statusFor(section: Section, attention: readonly AttentionItem[] | undefined): AttentionItem | undefined {
  if (!attention) return undefined;
  return attention.find((a) => a.to === section.path || a.to.startsWith(`${section.path}/`));
}

const SHARE_PHONE: Record<TileShare['phone'], string> = { 3: 'col-span-3', 6: 'col-span-6' };
const SHARE_WIDE: Record<TileShare['wide'], string> = { 2: 'sm:col-span-2', 3: 'sm:col-span-3', 6: 'sm:col-span-6' };
/** Карточка во весь ряд — строкой (значок слева, название справа), иначе столбиком. */
const FLOW_PHONE = { row: 'flex-row items-center gap-3', column: 'min-h-[96px] flex-col justify-between gap-2.5' } as const;
const FLOW_WIDE = {
  row: 'sm:min-h-0 sm:flex-row sm:items-center sm:justify-start sm:gap-3',
  column: 'sm:min-h-[96px] sm:flex-col sm:items-stretch sm:justify-between sm:gap-2.5',
} as const;

function Tile({ section, status, share }: { section: Section; status: AttentionItem | undefined; share: TileShare }) {
  return (
    <div
      className={cn(
        'press card relative flex h-full rounded-2xl p-3.5 shadow-card transition-colors hover:bg-surface-2 active:bg-border/60',
        FLOW_PHONE[share.phone === 6 ? 'row' : 'column'],
        FLOW_WIDE[share.wide === 6 ? 'row' : 'column'],
      )}
    >
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
        <Icon name={section.icon} size={24} />
      </span>
      <div className="min-w-0">
        {/* Ссылка-растяжка (after:inset-0): нажимается вся плитка, а имя ссылки — только название раздела. */}
        <Link to={section.path} className="block text-[15px] font-semibold leading-tight text-text after:absolute after:inset-0">
          {section.title}
        </Link>
        {/* Статус в потоке под названием: плитка растёт, если текст длинный, и соседние плитки ряда тянутся за ней. */}
        {status && (
          <p className={cn('mt-0.5 break-words text-caption font-semibold', status.tone === 'danger' ? 'text-danger' : 'text-warning')}>
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * «Ещё»: разделы, которым не хватило места в нижней панели, по смысловым группам, плитками в две колонки (на широком экране — в три); неполный
 * ряд плитки занимают целиком. На плитке — статус «Требует внимания». Внизу — вход в настройку нижнего меню (какие разделы вынести вниз).
 */
export default function MorePage() {
  const attention = useAttention();
  const [bar] = useNavBar();
  return (
    <>
      <PageHeader title="Ещё" />
      {moreGroups(bar).map((g) => (
        <section key={g.group} aria-labelledby={`more-${g.group}`} className="mb-6">
          <SectionHeader id={`more-${g.group}`}>{g.title}</SectionHeader>
          <ul className="grid grid-cols-6 gap-2.5">
            {g.items.map((section, i) => {
              const share = tileShare(i, g.items.length);
              return (
                <li key={section.id} className={cn(SHARE_PHONE[share.phone], SHARE_WIDE[share.wide])}>
                  <Tile section={section} status={statusFor(section, attention)} share={share} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <Link
        to="/settings?section=menu"
        className="mx-auto mb-2 flex min-h-[44px] w-fit items-center gap-2 rounded-lg px-3 text-sm font-semibold text-brand hover:bg-brand/10"
      >
        <Icon name="sliders" size={18} />
        Настроить нижнее меню
      </Link>
    </>
  );
}
