import { IconMinus, IconPlus } from './brand/Icons.jsx';
import {
  ALLOWANCE_PRESETS,
  DRIVE_PRESETS,
  clampAllowanceValue,
  clampDriveValue,
  needsDriveControl,
} from './formatSetup.js';

export default function FormatRuleControls({
  format,
  allowance,
  minDrives,
  scrambleUseTeamSplit,
  onAllowance,
  onMinDrives,
  onScrambleMode,
}) {
  const isScramble = format?.family === 'scramble';
  const showDrives = needsDriveControl(format);
  const flatSelected = !isScramble || scrambleUseTeamSplit === false;

  return (
    <div className="rule-controls">
      <div className="stack">
        <h3>Handicap allowance</h3>
        <p className="muted">Set the percentage used for Playing Handicap on this round.</p>
        {isScramble && (
          <div className="pill-row">
            <button
              type="button"
              className={`chip ${scrambleUseTeamSplit !== false ? 'active' : ''}`}
              onClick={() => onScrambleMode(true)}
            >
              WHS team split
            </button>
            <button
              type="button"
              className={`chip ${scrambleUseTeamSplit === false ? 'active' : ''}`}
              onClick={() => onScrambleMode(false)}
            >
              Flat allowance
            </button>
          </div>
        )}
        {flatSelected && (
          <>
            <div className="pill-row">
              {ALLOWANCE_PRESETS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  className={`chip ${Number(allowance) === pct ? 'active' : ''}`}
                  onClick={() => onAllowance(pct)}
                >
                  {pct}%
                </button>
              ))}
            </div>
            <div className="stepper">
              <button type="button" className="pm-btn" onClick={() => onAllowance(clampAllowanceValue(Number(allowance) - 1))} aria-label="Lower handicap allowance">
                <IconMinus />
              </button>
              <label className="stepper-value">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={allowance}
                  onChange={(e) => onAllowance(clampAllowanceValue(e.target.value))}
                  aria-label="Handicap allowance percent"
                />
              </label>
              <button type="button" className="pm-btn" onClick={() => onAllowance(clampAllowanceValue(Number(allowance) + 1))} aria-label="Raise handicap allowance">
                <IconPlus />
              </button>
            </div>
          </>
        )}
      </div>

      {showDrives && (
        <div className="stack">
          <h3>Drives per player</h3>
          <p className="muted">Minimum drives each player must use. Off means no quota.</p>
          <div className="pill-row">
            {DRIVE_PRESETS.map((count) => (
              <button
                key={count}
                type="button"
                className={`chip ${Number(minDrives) === count ? 'active' : ''}`}
                onClick={() => onMinDrives(count)}
              >
                {count === 0 ? 'Off' : count}
              </button>
            ))}
          </div>
          <div className="stepper">
            <button type="button" className="pm-btn" onClick={() => onMinDrives(clampDriveValue(Number(minDrives) - 1))} aria-label="Lower drives per player">
              <IconMinus />
            </button>
            <label className="stepper-value">
              <input
                type="number"
                min="0"
                max="18"
                value={minDrives}
                onChange={(e) => onMinDrives(clampDriveValue(e.target.value))}
                aria-label="Drives per player"
              />
            </label>
            <button type="button" className="pm-btn" onClick={() => onMinDrives(clampDriveValue(Number(minDrives) + 1))} aria-label="Raise drives per player">
              <IconPlus />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
