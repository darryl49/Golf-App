import { useEffect, useState } from 'react';
import { loadSession } from './api.js';
import { IconMinus, IconPlus } from './brand/Icons.jsx';
import { formatHandicapIndex, playingHandicapLabel } from './handicapFormat.js';
import { playerTeeBadge, teeShortName } from './teeFormat.js';
import TeePicker from './TeePicker.jsx';

function stepIndex(value, delta) {
  const raw = String(value ?? '').trim().replace(',', '.');
  const plus = raw.startsWith('+');
  const numeric = Number(plus ? raw.slice(1) : raw);
  const current = Number.isFinite(numeric) ? (plus ? -Math.abs(numeric) : numeric) : 18;
  const next = Math.round((current + delta) * 10) / 10;
  return formatHandicapIndex(next);
}

function stepPlaying(value, delta) {
  const numeric = Number(value);
  const current = Number.isFinite(numeric) ? Math.round(numeric) : 0;
  return String(current + delta);
}

export default function HandicapEditor({
  player,
  roundId,
  code,
  api,
  setData,
  setMessage,
  showPlayingOverride = true,
  courseTees = [],
  roundTee = null,
}) {
  const [open, setOpen] = useState(false);
  const [indexValue, setIndexValue] = useState(formatHandicapIndex(player.handicapIndex));
  const [playingValue, setPlayingValue] = useState(
    String(player.manualPlayingHandicap ?? player.playingHandicap ?? 0),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedTeeId = player.teeOverride ? player.teeId : 'round';

  useEffect(() => {
    if (open) return;
    setIndexValue(formatHandicapIndex(player.handicapIndex));
    setPlayingValue(String(player.manualPlayingHandicap ?? player.playingHandicap ?? 0));
  }, [player.handicapIndex, player.manualPlayingHandicap, player.playingHandicap, open]);

  const saveIndex = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await api.updatePlayerHandicap(code, player.id, {
        handicapIndex: indexValue,
        roundId,
        groupId: loadSession()?.groupId || null,
      });
      setData(payload);
      setMessage?.(`${player.name} Handicap Index updated. Scores recalculated.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const savePlaying = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await api.updatePlayingHandicap(code, roundId, player.id, {
        manualPlayingHandicap: Number(playingValue),
        groupId: loadSession()?.groupId || null,
      });
      setData(payload);
      setMessage?.(`${player.name} Playing Handicap set to ${playingValue} for this round.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveTee = async (teeId) => {
    setBusy(true);
    setError('');
    try {
      const payload = await api.updatePlayerTee(code, roundId, player.id, teeId === 'round'
        ? { useRoundTee: true, groupId: loadSession()?.groupId || null }
        : { teeId, groupId: loadSession()?.groupId || null });
      setData(payload);
      const next = payload.players.find((item) => item.id === player.id);
      setMessage?.(
        teeId === 'round'
          ? `${player.name} is back on the round tee. Scores recalculated.`
          : `${player.name} switched to ${next?.teeName || 'a different'} tee. Scores recalculated.`,
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetPlaying = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await api.updatePlayingHandicap(code, roundId, player.id, {
        useCalculated: true,
        groupId: loadSession()?.groupId || null,
      });
      setData(payload);
      const next = payload.players.find((item) => item.id === player.id);
      setPlayingValue(String(next?.playingHandicap ?? player.calculatedPlayingHandicap ?? 0));
      setMessage?.(`${player.name} Playing Handicap reset to the calculated value.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="handicap-card">
      <div className="spread">
        <div>
          <strong>{player.name}{player.isGhost ? ' · Ghost' : ''}</strong>
          <div className="muted">
            Index {formatHandicapIndex(player.handicapIndex)} · Course {player.courseHandicap} · {playingHandicapLabel(player)}
          </div>
          {player.teeSummary && (
            <div className="muted">{player.teeOverride ? playerTeeBadge(player) : player.teeSummary}</div>
          )}
        </div>
        <div className="stack" style={{ alignItems: 'flex-end' }}>
          {player.playingHandicapManual && <span className="badge lock">Manual · {player.playingHandicap}</span>}
          {player.teeOverride && <span className="badge">{playerTeeBadge(player)}</span>}
        </div>
      </div>
      <button
        type="button"
        className="btn ghost"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? 'Close' : 'Edit'}
      </button>
      {open && (
        <div className="stack handicap-edit">
          <label className="field">Handicap Index
            <div className="stepper">
              <button type="button" className="pm-btn" aria-label={`Lower ${player.name} Handicap Index`} onClick={() => setIndexValue(stepIndex(indexValue, -0.1))}>
                <IconMinus />
              </button>
              <div className="stepper-value">
                <input
                  inputMode="decimal"
                  value={indexValue}
                  onChange={(e) => setIndexValue(e.target.value)}
                  aria-label={`${player.name} Handicap Index`}
                />
              </div>
              <button type="button" className="pm-btn" aria-label={`Raise ${player.name} Handicap Index`} onClick={() => setIndexValue(stepIndex(indexValue, 0.1))}>
                <IconPlus />
              </button>
            </div>
          </label>
          <button type="button" className="btn" disabled={busy} onClick={saveIndex}>Save Handicap Index</button>

          {!!courseTees.length && (
            <>
              <p className="muted">
                Round tee {roundTee ? teeShortName(roundTee) : ''}. Pick a different tee if this player is not playing the same markers as the group.
              </p>
              <button
                type="button"
                className={`option ${selectedTeeId === 'round' ? 'selected' : ''}`}
                disabled={busy}
                onClick={() => saveTee('round')}
              >
                <span className="radio" />
                <span>
                  <strong>Round tee ({roundTee ? teeShortName(roundTee) : 'selected'})</strong>
                  {roundTee && <span className="desc">Slope {roundTee.slopeRating} · CR {roundTee.courseRating} · Par {roundTee.par}</span>}
                </span>
              </button>
              <TeePicker
                tees={courseTees}
                value={player.teeOverride ? player.teeId : ''}
                disabled={busy}
                label="Player tee"
                onChange={(teeId) => saveTee(teeId)}
              />
            </>
          )}

          {showPlayingOverride && (
            <>
              <p className="muted">
                Calculated Playing Handicap {player.calculatedPlayingHandicap ?? player.playingHandicap}.
                Set a whole-number override for this round if the society is using a cut, cap or manual shot count.
              </p>
              <label className="field">Manual Playing Handicap
                <div className="stepper">
                  <button type="button" className="pm-btn" aria-label={`Lower ${player.name} Playing Handicap`} onClick={() => setPlayingValue(stepPlaying(playingValue, -1))}>
                    <IconMinus />
                  </button>
                  <div className="stepper-value">
                    <input
                      inputMode="numeric"
                      value={playingValue}
                      onChange={(e) => setPlayingValue(e.target.value)}
                      aria-label={`${player.name} Playing Handicap`}
                    />
                  </div>
                  <button type="button" className="pm-btn" aria-label={`Raise ${player.name} Playing Handicap`} onClick={() => setPlayingValue(stepPlaying(playingValue, 1))}>
                    <IconPlus />
                  </button>
                </div>
              </label>
              <button type="button" className="btn" disabled={busy} onClick={savePlaying}>Save Playing Handicap</button>
              <button type="button" className="btn ghost" disabled={busy || !player.playingHandicapManual} onClick={resetPlaying}>
                Use calculated
              </button>
            </>
          )}

          {!!player.shots?.length && (
            <div>
              <h3>Shots received</h3>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {player.shots.map((shot) => (
                  <span key={shot.hole} className="badge">Hole {shot.hole} · {shot.shots}</span>
                ))}
              </div>
            </div>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}

export function SocietyIndexEditor({ member, onSave }) {
  const [open, setOpen] = useState(false);
  const [indexValue, setIndexValue] = useState(formatHandicapIndex(member.handicapIndex));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) setIndexValue(formatHandicapIndex(member.handicapIndex));
  }, [member.handicapIndex, open]);

  return (
    <div className="stack">
      {!open ? (
        <button type="button" className="btn ghost" onClick={() => setOpen(true)}>Edit Handicap Index</button>
      ) : (
        <div className="stack handicap-edit">
          <label className="field">Handicap Index
            <div className="stepper">
              <button type="button" className="pm-btn" aria-label={`Lower ${member.name} Handicap Index`} onClick={() => setIndexValue(stepIndex(indexValue, -0.1))}>
                <IconMinus />
              </button>
              <div className="stepper-value">
                <input
                  inputMode="decimal"
                  value={indexValue}
                  onChange={(e) => setIndexValue(e.target.value)}
                  aria-label={`${member.name} Handicap Index`}
                />
              </div>
              <button type="button" className="pm-btn" aria-label={`Raise ${member.name} Handicap Index`} onClick={() => setIndexValue(stepIndex(indexValue, 0.1))}>
                <IconPlus />
              </button>
            </div>
          </label>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await onSave(indexValue);
                setOpen(false);
              } catch (err) {
                setError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Save Handicap Index
          </button>
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}
