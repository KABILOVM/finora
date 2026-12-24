import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { BackLink, type BackLinkProps } from './BackLink';
import { InfoTip } from './InfoTip';

export interface PageHeaderProps {
  title: string;
  /** Короткое пояснение под заголовком. */
  subtitle?: string;
  /** Пояснение к экрану под значком «i» у заголовка. */
  info?: ReactNode;
  /** Справа: кнопки действий. */
  actions?: ReactNode;
  /** Вложенный экран: «‹ Родитель» над заголовком. */
  back?: BackLinkProps;
  className?: string;
}

/** Заголовок страницы (единственный h1 на экране). Длинный переносится на вторую строку, а не обрезается многоточием. */
export function PageHeader({ title, subtitle, info, actions, back, className }: PageHeaderProps) {
  return (
    <header className={cn('pb-5 pt-2', className)}>
      {back && <BackLink {...back} />}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h1 className="line-clamp-2 break-words text-[1.75rem] font-extrabold leading-tight tracking-tight">{title}</h1>
            {info && <InfoTip>{info}</InfoTip>}
          </div>
          {subtitle && <p className="mt-0.5 text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
    </header>
  );
}
