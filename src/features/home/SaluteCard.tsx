import { daysToNewYear, greetedYear, launchSalute } from '@/season/salute';
import { pluralRu } from '@/lib/plural';

/** Новогодняя строка на «Главной»: сколько дней осталось (или поздравление) и кнопка, которая запускает салют в любой момент. */
export default function SaluteCard() {
  const now = new Date();
  const year = greetedYear(now);
  const days = daysToNewYear(now);
  return (
    <section aria-label="Новый год" className="salute-card">
      <p>
        {days === 0 ? (
          <strong>С Новым, {year} годом!</strong>
        ) : (
          <>
            До {year} года <strong>{days === 1 ? 'один день' : `${days} ${pluralRu(days, 'день', 'дня', 'дней')}`}</strong>
          </>
        )}
      </p>
      <button type="button" onClick={() => launchSalute()} className="press">
        Запустить салют
      </button>
    </section>
  );
}
