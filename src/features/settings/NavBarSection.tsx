import { DEFAULT_BAR, SECTIONS } from '@/app/sections';
import { Button } from '@/components/Button';
import type { ChipOption } from '@/components/ChipPicker';
import { IconSelect } from '@/components/IconSelect';
import { placeInBar, useNavBar } from '@/layout/navBar';
import { SettingsSection } from './SettingsSection';

/** Любой раздел можно поставить на кнопку; значок — тот же, что в меню. */
const OPTIONS: readonly ChipOption[] = SECTIONS.map((s) => ({ value: s.id, label: s.title, icon: `i:${s.icon}` }));

/** Где кнопка стоит относительно «+»: так понятнее, чем номер. */
const PLACE = ['слева', 'слева у «+»', 'справа у «+»'] as const;

/**
 * «Нижнее меню»: какие три раздела стоят в нижней панели телефона. «+» посередине и «Ещё» справа на месте всегда: без «Ещё»
 * до остальных разделов не добраться. Раздел, уже стоящий на другой кнопке, меняется с ней местами. Хранится на этом устройстве.
 * Список открывается от правого края: поле стоит справа, и влево у списка места больше, чем вправо.
 */
export function NavBarSection() {
  const [bar, saveBar] = useNavBar();
  const isDefault = bar.join(',') === DEFAULT_BAR.join(',');
  return (
    <SettingsSection title="Нижнее меню">
      <p className="text-sm text-muted">
        Какие разделы стоят внизу экрана телефона. «+» посередине и «Ещё» справа остаются на месте, остальные разделы — в «Ещё».
      </p>
      {bar.map((id, slot) => (
        <div key={slot} className="flex items-center gap-3">
          <span className="w-[5.5rem] shrink-0 text-sm text-muted">{PLACE[slot]}</span>
          <IconSelect
            label={`Кнопка ${slot + 1}`}
            options={OPTIONS}
            value={id}
            onChange={(next) => saveBar(placeInBar(bar, slot, next))}
            align="right"
            className="min-w-0 flex-1"
          />
        </div>
      ))}
      {!isDefault && (
        <Button variant="ghost" onClick={() => saveBar(DEFAULT_BAR)} className="self-start">
          Как было
        </Button>
      )}
    </SettingsSection>
  );
}
