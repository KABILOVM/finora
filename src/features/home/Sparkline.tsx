import { useId } from 'react';
import { SPARK_H, SPARK_W, type SparkPath } from './homeData';

export interface SparklineProps {
  path: SparkPath;
  className?: string;
}

/**
 * График остатка за две недели: линия рисуется слева направо, под ней мягкая заливка, на конце маркер. Рисунок растянут на весь блок,
 * поэтому высоту задаёт блок, а не ширина карточки: иначе на компьютере график вырастал и заходил под подписи над ним.
 * Декоративный (aria-hidden): значения читает ChartScrub поверх него. Анимация играет заново, когда меняется линия (ключ — она сама).
 */
export function Sparkline({ path: { d, lastY }, className }: SparklineProps) {
  const gradId = `spark-fill-${useId().replace(/:/g, '')}`;
  return (
    <div key={d} className={`relative h-full ${className ?? ''}`} aria-hidden="true">
      <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" className="spark-draw block h-full w-full overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.38" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="spark-area" d={`${d} L${SPARK_W} ${SPARK_H} L0 ${SPARK_H}Z`} fill={`url(#${gradId})`} />
        {/* non-scaling-stroke: рисунок растянут по ширине, а толщина линии везде одна */}
        <path className="spark-line" d={d} vectorEffect="non-scaling-stroke" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="spark-dot absolute right-0 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full bg-current" style={{ top: `${(lastY / SPARK_H) * 100}%` }} />
    </div>
  );
}
