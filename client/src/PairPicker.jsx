import { useMemo, useState } from 'react';
import { api } from './api.js';
import { playingHandicapLabel } from './handicapFormat.js';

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

export function PairStatus({ group, format, compact = false }) {
  const live = group?.inFourball;
  if (!live) return null;
  const unit = live.scoring === 'vegas' ? '' : ' pts';
  return (
    <div className={`pair-status ${compact ? 'compact' : ''}`}>
      <div className="spread">
        <strong>Pair 1 vs Pair 2</strong>
        <span className="badge ok">{live.matchStatus}</span>
      </div>
      <p>
        Pair 1 · {live.pair1?.total ?? 0}{unit}
        {' · '}
        Pair 2 · {live.pair2?.total ?? 0}{unit}
        {live.thru ? ` · Thru ${live.thru}` : ''}
      </p>
      {!compact && format?.family !== 'vegas' && format?.family !== 'pairs_betterball' && (
        <p className="muted">In-fourball pairs stay on this fourball. The round leaderboard is unchanged.</p>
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
}) {
  const pairFormat = Boolean(data.round?.pairFormat);
  const [open, setOpen] = useState(false);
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

  return (
    <div className="stack pair-picker">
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

      <PairStatus group={group} format={data.round.format} />

      {!pairFormat && allowToggle && (
        <button
          type="button"
          className={`chip ${group.inFourballPairs ? 'active' : ''}`}
          disabled={busy}
          onClick={() => run(
            { action: 'toggle-in-fourball-pairs', inFourballPairs: !group.inFourballPairs },
            group.inFourballPairs ? 'In-fourball pairs hidden.' : 'In-fourball pairs is on for this fourball.',
          )}
        >
          {group.inFourballPairs ? 'Hide in-fourball pairs' : 'Show in-fourball pairs'}
        </button>
      )}

      <button
        type="button"
        className="btn ghost"
        disabled={busy}
        onClick={() => {
          setOpen((value) => !value);
          setPicked([]);
        }}
      >
        {open ? 'Done selecting pairs' : 'Select pairs'}
      </button>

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
