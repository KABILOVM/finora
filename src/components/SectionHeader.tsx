import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { InfoTip } from './InfoTip';

export interface SectionHeaderProps {
  /** id заголовка: на него ссылается aria-labelledby раздела. */
  id?: string;
  children: ReactNode;
  /** Справа: счётчик, ссылка «Все». */
  action?: ReactNode;
  /** Пояснение к разделу под значком «i» у заголовка. */
  info?: ReactNode;
  /** id текста пояснения (для aria-describedby). */
  infoId?: string;
  className?: string;
}

/** Подзаголовок группы на странице (h2): один размер и отступ для «Ещё» и Настроек. Вид задаёт класс section-title (src/styles/look.css): у «Классики (прежней)» он мелкий и прописными. */
export function SectionHeader({ id, children, action, info, infoId, className }: SectionHeaderProps) {
  return (
    <div className={cn('mb-2.5 flex items-center justify-between gap-3 px-1', className)}>
      <div className="flex min-w-0 items-center gap-1">
        <h2 id={id} className="section-title">
          {children}
        </h2>
        {info && <InfoTip id={infoId}>{info}</InfoTip>}
      </div>
      {action}
    </div>
  );
}
