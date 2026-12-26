import { Icon } from '../../ui/icon';
import { messages } from '../../ui/language';
import { styleIds } from './display-styles';
import type { Settings } from './settings-state';

interface SegmentsProps<T extends string | number> {
  id: string;
  label: string;
  value: T;
  choices: readonly [T, string][];
  choose: (value: T) => boolean;
}

export function Segments<T extends string | number>({
  id,
  label,
  value,
  choices,
  choose,
}: SegmentsProps<T>) {
  const index = choices.findIndex(([key]) => key === value);
  return (
    <div class="segment-row" role="radiogroup" aria-labelledby={id + '-label'} id={id}>
      <span id={id + '-label'}>{label}</span>
      <div class="segments" style={{ '--count': choices.length, '--index': index }}>
        {choices.map(([key, text]) => (
          <label key={key}>
            <input
              type="radio"
              name={id}
              value={key}
              checked={value === key}
              onClick={(event) => {
                // Cancel the native toggle if storage rejected the update.
                if (!choose(key)) event.preventDefault();
              }}
            />
            {text}
          </label>
        ))}
      </div>
    </div>
  );
}

export function StylePicker({ settings }: { settings: Settings }) {
  const labels = messages.value.settings;
  const style = settings.style.value;
  const hasCustom = settings.hasCustom.value;
  return (
    <div id="display-style" role="radiogroup" aria-label={labels.displayStyle}>
      {styleIds.map((id) => (
        <label class="style-card" key={id}>
          <input
            type="radio"
            name="display-style"
            value={id}
            id={'style-' + id}
            checked={style === id}
            disabled={id === 'custom' && !hasCustom}
            title={id === 'custom' && !hasCustom ? labels.customHint : undefined}
            onClick={(event) => {
              if (!settings.chooseStyle(id)) event.preventDefault();
            }}
          />
          <Icon name={id} />
          <Icon name="check" />
          {labels.styles[id]}
        </label>
      ))}
    </div>
  );
}
