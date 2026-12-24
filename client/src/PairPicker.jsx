import { useMemo, useState } from 'react';
import { api } from './api.js';
import { playingHandicapLabel } from './handicapFormat.js';

export const SIDE_COMP_OPTIONS = [
  { id: 'off', label: 'Off', desc: 'No side competition in this fourball.' },
  { id: 'pairs_match_play', label: 'Pairs Match Play', desc: 'Best net score wins the hole for Pair 1 or Pair 2.' },
  { id: 'pairs_betterball_stableford', label: 'Pairs Betterball Stableford', desc: 'Best Stableford score on each hole for each pair.' },
  { id: 'pairs_combined_stableford', label: 'Pairs Combined Stableford', desc: 'Both players’ Stableford points added together.' },
];

function playerName(players, id) {
  const player = (players || []).find((item) => item.id === id);
  if (!player) return 'Player';
  return `${player.name}${player.isGhost ? ' · Ghost' : ''}`;
}

function firstName(name) {
  return String(name || 'Player').split(' ')[0];
}

export function pairNames(players, ids) {
  const names = (ids || []).map((id) => playerName(players, id)).filter(Boolean);
  if (names.length >= 2) return `${names[0]} and ${names[1]}`;
  return names[0] || 'Pair not set';
}

export function canShowPairPicker(group) {
  return Boolean(group?.canSelectPairs || (group?.playerIds || []).length >= 3);
}

function currentHoleRow(live, hole) {
  if (!live?.holes || hole == null) return null;
  return live.holes.find((row) => Number(row.hole) === Number(hole)) || null;
}

export function PairStatus({ group, format, compact = false }) {
  const live = group?.inFourball;
  if (!live) return null;
  const unit = live.scoring === 'vegas' ? '' : ' pts';
  return (
    <div className={`pair-status ${compact ? 'compact' : ''}`}>
      <div className="spread">
        <strong>Main format · Pair 1 vs Pair 2</strong>
        <span className="badge ok">{live.matchStatus}</span>
      </div>
      <p>
        Pair 1 · {live.pair1?.total ?? 0}{unit}
        {' · '}
        Pair 2 · {live.pair2?.total ?? 0}{unit}
        {live.thru ? ` · Thru ${live.thru}` : ''}
      </p>
      {!compact && format?.family !== 'vegas' && format?.family !== 'pairs_betterball' && (
        <p className="muted">Pair totals stay on this fourball. The round leaderboard is unchanged.</p>
      )}
    </div>
  );
}

export function SideCompStatus({ group, hole = null, compact = false }) {
  const live = group?.sideComp;
  if (!live) return null;
  const holeRow = currentHoleRow(live, hole);
  const matchPlay = live.scoring === 'pairs_match_play';
  return (
    <div className={`pair-status side-comp-status ${compact ? 'compact' : ''}`}>
      <div className="spread">
        <strong>Side comp · {live.label || 'Pairs'}</strong>
        <span className="badge ok">{live.matchStatus}</span>
      </div>
      {matchPlay ? (
        <p>
          Pair 1 · {live.pair1Wins ?? 0} won
          {' · '}
          Pair 2 · {live.pair2Wins ?? 0} won
          {' · '}
          Halved {live.holesHalved ?? 0}
          {live.holesPlayed ? ` · Thru ${live.holesPlayed}` : ''}
          {live.holesRemaining != null ? ` · ${live.holesRemaining} to play` : ''}
        </p>
      ) : (
        <p>
          Pair 1 · {live.pair1?.total ?? 0} pts
          {' · '}
          Pair 2 · {live.pair2?.total ?? 0} pts
          {live.thru ? ` · Thru ${live.thru}` : ''}
        </p>
      )}
      {live.clinched && live.clinchedResult && (
        <p className="muted">Match result · {live.clinchedResult}{live.playedOut ? ' · played out' : ''}</p>
      )}
      {holeRow?.holeResult && <p>{holeRow.holeResult}</p>}
      {!holeRow?.holeResult && live.lastHoleResult && hole == null && <p>{live.lastHoleResult}</p>}
      {!compact && (
        <p className="muted">Side competition stays on this fourball. The round leaderboard is unchanged.</p>
      )}
    </div>
  );
}

export default function PairPicker({
  code,
  data,
  group,
  setData,
  setMessage,
  allowToggle = true,
  hole = null,
}) {
  const pairFormat = Boolean(data.round?.pairFormat);
  const sideCompFormat = group.sideCompFormat || 'off';
  const sideOn = sideCompFormat !== 'off';
  const [open, setOpen] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const players = data.players || [];
  const pair1 = group.pair1 || [];
  const pair2 = group.pair2 || [];
  const members = useMemo(
    () => (group.playerIds || []).map((id) => players.find((player) => player.id === id)).filter(Boolean),
    [group.playerIds, players],
  );

  if (!canShowPairPicker(group)) return null;

  const run = async (body, success) => {
    setBusy(true);
    try {
      const payload = await api.pairs(code, { roundId: data.round.id, groupId: group.id, ...body });
      setData(payload);
      setMessage?.(success);
      setPicked([]);
      return payload;
    } catch (err) {
      setMessage?.(err.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const tapPlayer = async (playerId) => {
    if (!open) return;
    if (picked.includes(playerId)) {
      setPicked(picked.filter((id) => id !== playerId));
      return;
    }
    const next = [...picked, playerId];
    if (next.length < 2) {
      setPicked(next);
      return;
    }
    await run({ pair1: next.slice(0, 2) }, 'Pairs updated.');
  };

  const chooseSide = async (formatId) => {
    const option = SIDE_COMP_OPTIONS.find((item) => item.id === formatId);
    await run(
      { action: 'set-side-comp', sideCompFormat: formatId },
      formatId === 'off' ? 'Side competition turned off.' : `${option?.label || 'Side competition'} is on for this fourball.`,
    );
    setSideOpen(false);
  };

  return (
    <div className="stack pair-picker">
      {(pairFormat || sideOn || open) && (
        <div className="pair-groups">
          <div className="pair-block">
            <strong>Pair 1</strong>
            <p>{pairNames(players, pair1)}</p>
          </div>
          <div className="pair-block">
            <strong>Pair 2</strong>
            <p>{pairNames(players, pair2)}</p>
          </div>
        </div>
      )}

      {pairFormat && !sideOn && <PairStatus group={group} format={data.round.format} />}
      {pairFormat && sideOn && (
        <p className="muted">Main format stays Pair 1 versus Pair 2. The side competition is scored separately.</p>
      )}
      {sideOn && <SideCompStatus group={group} hole={hole} />}

      <div className="pair-actions">
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() => {
            setOpen((value) => !value);
            setPicked([]);
            setSideOpen(false);
          }}
        >
          {open ? 'Done selecting pairs' : 'Select pairs'}
        </button>
        {allowToggle && (
          <button
            type="button"
            className={`btn ghost ${sideOn ? 'side-on' : ''}`}
            disabled={busy}
            aria-expanded={sideOpen}
            onClick={() => {
              setSideOpen((value) => !value);
              setOpen(false);
            }}
          >
            {sideOpen ? 'Done' : (sideOn ? group.sideCompLabel || 'Side comp' : 'Side comp')}
          </button>
        )}
      </div>

      {sideOpen && allowToggle && (
        <div className="stack side-comp-picker" role="listbox" aria-label="Side competition">
          <p className="muted">Choose a side competition for this fourball. Scores stay as entered.</p>
          {SIDE_COMP_OPTIONS.map((option) => (
            <button
              type="button"
              key={option.id}
              role="option"
              aria-selected={sideCompFormat === option.id}
              className={`slot-btn ${sideCompFormat === option.id ? 'selected' : ''}`}
              disabled={busy}
              onClick={() => chooseSide(option.id)}
            >
              <strong>{option.label}</strong>
              <span className="desc">{option.desc}</span>
            </button>
          ))}
        </div>
      )}

      {open && (
        <div className="stack">
          <p className="muted">
            Tap two players for Pair 1. The other players become Pair 2.
            {picked.length === 1 ? ` ${firstName(playerName(players, picked[0]))} is selected.` : ''}
          </p>
          {members.map((player) => {
            const inPair1 = pair1.includes(player.id);
            const selected = picked.includes(player.id);
            return (
              <div className="stack" key={player.id}>
                <button
                  type="button"
                  className={`slot-btn ${selected ? 'selected' : ''}`}
                  disabled={busy}
                  onClick={() => tapPlayer(player.id)}
                >
                  <strong>{player.name}{player.isGhost ? ' · Ghost' : ''}</strong>
                  <span className="desc">{inPair1 ? 'Pair 1' : 'Pair 2'} · {playingHandicapLabel(player)}</span>
                </button>
                <div className="pill-row">
                  <button
                    type="button"
                    className="chip"
                    disabled={busy || inPair1}
                    onClick={() => run({ playerId: player.id, pair: 1 }, `${firstName(player.name)} moved to Pair 1.`)}
                  >
                    Move to Pair 1
                  </button>
                  <button
                    type="button"
                    className="chip"
                    disabled={busy || !inPair1}
                    onClick={() => run({ playerId: player.id, pair: 2 }, `${firstName(player.name)} moved to Pair 2.`)}
                  >
                    Move to Pair 2
                  </button>
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="btn ghost"
            disabled={busy}
            onClick={() => run({ swapPairs: true }, 'Pair 1 and Pair 2 swapped.')}
          >
            Swap pairs
          </button>
        </div>
      )}
    </div>
  );
}
