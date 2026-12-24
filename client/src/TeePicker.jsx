import { formatTeeSummary, teeShortName } from './teeFormat.js';

export default function TeePicker({
  tees = [],
  value,
  onChange,
  label = 'Tee',
  disabled = false,
}) {
  if (!tees.length) {
    return <p className="muted">This course has no tees yet.</p>;
  }

  return (
    <div className="stack tee-picker">
      {label ? <p className="tee-picker-label">{label}</p> : null}
      {tees.map((tee) => {
        const selected = tee.id === value;
        return (
          <button
            key={tee.id}
            type="button"
            className={`option tee-option ${selected ? 'selected' : ''}`}
            disabled={disabled}
            aria-pressed={selected}
            onClick={() => onChange?.(tee.id)}
          >
            <span className="radio" />
            <span>
              <strong>{teeShortName(tee)}</strong>
              <span className="desc">{formatTeeSummary(tee).replace(`${teeShortName(tee)} · `, '')}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
