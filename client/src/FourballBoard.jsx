import { useMemo, useState } from 'react';
import { api } from './api.js';
import {
  filterByName,
  substituteCandidates,
  waitingRosterMembers,
} from './rosterFilter.js';

function playerLabel(player) {
  if (!player) return 'Empty slot';
  const bits = [player.name];
  if (player.isGhost) bits.push('Ghost');
  return bits.join(' · ');
}

function firstName(name) {
  return String(name || 'Player').split(' ')[0];
}

function SubstitutePicker({
  selectedPlayer,
  unassignedPlayers,
  unassignedMembers,
  busy,
  onPick,
}) {
  const [query, setQuery] = useState('');
  const roundCandidates = substituteCandidates({
    unassignedPlayers,
    unassignedMembers: [],
    excludePlayerId: selectedPlayer.id,
    query,
  });
  const rosterCandidates = query.trim()
    ? substituteCandidates({
      unassignedPlayers: [],
      unassignedMembers,
      excludePlayerId: selectedPlayer.id,
      query,
    })
    : [];
  const candidates = [...roundCandidates, ...rosterCandidates];

  return (
    <div className="stack">
      <label className="field">Search substitute by name
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search substitute by name"
          aria-label="Search substitute by name"
        />
      </label>
      {!query.trim() && !!unassignedMembers.filter((member) => !member.playerId).length && (
        <p className="muted">Type a name to search the Society roster.</p>
      )}
      {query.trim() && !candidates.length && <p className="muted">No substitute matches that name.</p>}
      {candidates.map((candidate) => (
        <button
          type="button"
          key={candidate.key}
          className="slot-btn"
          disabled={busy}
          onClick={() => onPick(candidate)}
        >
          <strong>{candidate.name}{candidate.isGhost ? ' · Ghost' : ''}</strong>
          <span className="desc">
            Handicap index {candidate.handicapIndex}
            {candidate.kind === 'member' ? ' · Society roster' : ''}
          </span>
        </button>
      ))}
    </div>
  );
}

export default function FourballBoard({ code, data, setData, setMessage }) {
  const pairFormat = Boolean(data.round?.pairFormat);
  const [selected, setSelected] = useState(null);
  const [targetGroupId, setTargetGroupId] = useState(data.groups[0]?.id || '');
  const [guest, setGuest] = useState({ name: '', handicapIndex: 18 });
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterQuery, setRosterQuery] = useState('');

  const unassignedPlayers = useMemo(
    () => filterByName(data.unassignedPlayers || [], ''),
    [data.unassignedPlayers],
  );
  const rosterWaiting = useMemo(
    () => waitingRosterMembers(data.unassignedMembers),
    [data.unassignedMembers],
  );
  const rosterMatches = useMemo(
    () => filterByName(rosterWaiting, rosterQuery),
    [rosterWaiting, rosterQuery],
  );
  const tripPlayers = unassignedPlayers.filter((player) => !player.societyMemberId);

  const selectedPlayer = useMemo(() => {
    if (!selected) return null;
    if (selected.playerId) {
      const player = (data.players || []).find((item) => item.id === selected.playerId);
      return player ? { ...player, ...selected, name: player.name } : selected;
    }
    return selected;
  }, [selected, data.players]);

  const run = async (body, success) => {
    setBusy(true);
    try {
      const payload = await api.fourballs(code, { roundId: data.round.id, ...body });
      setData(payload);
      setMessage(success);
      setConfirm(null);
      return payload;
    } catch (err) {
      if (err.needsConfirm) {
        setConfirm({ body, message: err.message, success });
      } else {
        setMessage(err.message);
      }
      return null;
    } finally {
      setBusy(false);
    }
  };

  const assignSelected = async (groupId, slot) => {
    if (!selected) {
      setTargetGroupId(groupId);
      return;
    }
    const body = {
      action: selected.playerId && selected.assignedGroupId ? 'move' : 'assign',
      groupId,
      toGroupId: groupId,
      fromGroupId: selected.assignedGroupId || undefined,
      slot,
      playerId: selected.playerId || undefined,
      memberId: selected.memberId && !selected.playerId ? selected.memberId : undefined,
    };
    if (selected.playerId && selected.assignedGroupId && selected.assignedGroupId !== groupId) {
      body.action = 'move';
    } else if (selected.playerId && selected.assignedGroupId === groupId) {
      setSelected(null);
      return;
    } else {
      body.action = 'assign';
    }
    const payload = await run(body, 'Fourball updated. Handicaps are ready.');
    if (payload) setSelected(null);
  };

  const pickSubstitute = (group, candidate) => {
    run({
      action: selectedPlayer.isGhost ? 'replace-ghost' : 'substitute',
      groupId: group.id,
      playerId: selectedPlayer.id,
      ghostPlayerId: selectedPlayer.id,
      replacementPlayerId: candidate.kind === 'player' ? candidate.id : undefined,
      replacementMemberId: candidate.kind === 'member' ? candidate.id : undefined,
    }, 'Player substituted. Handicaps recalculated.');
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <h3>Fourball allocation</h3>
          <span className="badge">{data.round.status === 'setup' ? 'Setup' : 'Live'}</span>
        </div>
        <p className="muted">
          Tap a player, then tap a fourball slot. Playing Handicaps use this round’s course, tee and allowance.
          {pairFormat ? ' Pair 1 is A and B. Pair 2 is C and D.' : ''}
        </p>
        <div className="pill-row">
          <button type="button" className="chip" disabled={busy} onClick={() => run({ action: 'add-group' }, 'Fourball added.')}>
            Add a fourball
          </button>
          <button
            type="button"
            className="chip"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setData(await api.autoGroups(code, data.round.id));
                setMessage('Unassigned players filled into fourballs.');
              } catch (err) {
                setMessage(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Fill remaining slots
          </button>
        </div>
      </div>

      <div className="card stack">
        <h3>Unassigned players</h3>
        {!unassignedPlayers.length && <p className="muted">Everyone in this round is in a fourball.</p>}
        {unassignedPlayers.map((player) => (
          <button
            type="button"
            key={player.id}
            className={`slot-btn ${selected?.playerId === player.id ? 'selected' : ''}`}
            onClick={() => setSelected({ ...player, playerId: player.id })}
          >
            <strong>{player.name}{player.isGhost ? ' · Ghost' : ''}</strong>
            <span className="desc">Index {player.handicapIndex} · Course {player.courseHandicap} · Playing {player.playingHandicap}</span>
          </button>
        ))}
        {!!tripPlayers.length && <p className="muted">Guests and trip players stay on this round until you place them.</p>}

        {!!rosterWaiting.length && (
          <div className="stack">
            <button
              type="button"
              className={`slot-btn roster-toggle ${rosterOpen ? 'selected' : ''}`}
              onClick={() => setRosterOpen((open) => !open)}
              aria-expanded={rosterOpen}
            >
              <strong>Society roster · {rosterWaiting.length} available</strong>
              <span className="desc">{rosterOpen ? 'Hide members who are not playing this week' : 'Show members who can step in'}</span>
            </button>
            {rosterOpen && (
              <div className="stack">
                <label className="field">Search roster by name
                  <input
                    value={rosterQuery}
                    onChange={(e) => setRosterQuery(e.target.value)}
                    placeholder="Search roster by name"
                    aria-label="Search roster by name"
                  />
                </label>
                {!rosterMatches.length && <p className="muted">No roster member matches that name.</p>}
                {rosterMatches.map((member) => (
                  <button
                    type="button"
                    key={member.memberId}
                    className={`slot-btn ${selected?.memberId === member.memberId ? 'selected' : ''}`}
                    onClick={() => setSelected({ ...member, source: 'roster' })}
                  >
                    <strong>{member.name}</strong>
                    <span className="desc">Handicap index {member.handicapIndex}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card stack">
        <h3>Add a guest</h3>
        <div className="row">
          <input placeholder="Guest name" value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
          <input type="number" step="0.1" value={guest.handicapIndex} onChange={(e) => setGuest({ ...guest, handicapIndex: e.target.value })} />
        </div>
        <button
          type="button"
          className="btn ghost"
          disabled={busy || !guest.name.trim() || !targetGroupId}
          onClick={async () => {
            const payload = await run({
              action: 'assign',
              groupId: targetGroupId,
              name: guest.name.trim(),
              handicapIndex: Number(guest.handicapIndex) || 18,
            }, 'Guest added to the fourball.');
            if (payload) setGuest({ name: '', handicapIndex: 18 });
          }}
        >
          Add guest to selected fourball
        </button>
      </div>

      {data.groups.map((group) => (
        <div className={`card stack ${targetGroupId === group.id ? 'group-active' : ''}`} key={group.id}>
          <div className="spread">
            <h3>{group.name}</h3>
            <span className="badge">{group.playerIds.length}/4</span>
          </div>
          {pairFormat && (
            <p className="muted">Pair 1: A and B · Pair 2: C and D</p>
          )}
          {(group.slots || []).map((slot) => {
            const player = slot.playerId ? data.players.find((item) => item.id === slot.playerId) : null;
            return (
              <div className="slot-row" key={`${group.id}-${slot.slot}`}>
                <button
                  type="button"
                  className={`slot-btn ${selected?.playerId && selected.playerId === slot.playerId ? 'selected' : ''} ${!slot.playerId ? 'empty' : ''}`}
                  onClick={() => {
                    setTargetGroupId(group.id);
                    if (!slot.playerId) {
                      assignSelected(group.id, slot.slot);
                      return;
                    }
                    setSelected({ ...player, playerId: player.id, assignedGroupId: group.id, slot: slot.slot });
                  }}
                >
                  <strong>{pairFormat ? `${slot.label} · ` : ''}{slot.playerId ? playerLabel(player) : 'Tap to place a player'}</strong>
                  {player && (
                    <span className="desc">
                      Course {player.courseHandicap} · Playing {player.playingHandicap}
                      {player.scoreCount ? ` · ${player.scoreCount} scores` : ''}
                    </span>
                  )}
                </button>
                {selectedPlayer?.assignedGroupId === group.id && selectedPlayer?.playerId === slot.playerId && (
                  <div className="stack amend-box">
                    <p>Amend {selectedPlayer.name}</p>
                    <div className="pill-row">
                      <button
                        type="button"
                        className="chip"
                        disabled={busy}
                        onClick={() => run({
                          action: 'drop',
                          groupId: group.id,
                          playerId: selectedPlayer.id,
                        }, `${selectedPlayer.name} dropped from this round. They stay on the roster.`)}
                      >
                        Drop player
                      </button>
                      <button
                        type="button"
                        className="chip"
                        disabled={busy}
                        onClick={() => run({
                          action: 'drop',
                          groupId: group.id,
                          playerId: selectedPlayer.id,
                          fillGhost: true,
                        }, `${selectedPlayer.name} dropped and a Ghost filled the gap.`)}
                      >
                        Drop and fill Ghost
                      </button>
                      {selectedPlayer.isGhost && (
                        <button
                          type="button"
                          className="chip"
                          disabled={busy || !guest.name.trim()}
                          onClick={() => run({
                            action: 'replace-ghost',
                            groupId: group.id,
                            ghostPlayerId: selectedPlayer.id,
                            replacementName: guest.name.trim(),
                            replacementHandicapIndex: Number(guest.handicapIndex) || 18,
                          }, 'Ghost replaced with the late player.')}
                        >
                          Replace Ghost
                        </button>
                      )}
                    </div>
                    {pairFormat && (
                      <div className="pill-row">
                        {[0, 1, 2, 3].filter((pairSlot) => pairSlot !== slot.slot && group.playerIds[pairSlot]).map((pairSlot) => (
                          <button
                            type="button"
                            key={pairSlot}
                            className="chip"
                            disabled={busy}
                            onClick={() => run({
                              action: 'swap',
                              groupId: group.id,
                              slotA: slot.slot,
                              slotB: pairSlot,
                            }, 'Pair slots swapped.')}
                          >
                            Swap with {['A', 'B', 'C', 'D'][pairSlot]}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="pill-row">
                      {data.groups.filter((item) => item.id !== group.id).map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          className="chip"
                          disabled={busy || item.playerIds.length >= 4}
                          onClick={() => run({
                            action: 'move',
                            playerId: selectedPlayer.id,
                            fromGroupId: group.id,
                            toGroupId: item.id,
                          }, `${firstName(selectedPlayer.name)} moved to ${item.name}.`)}
                        >
                          Move to {item.name}
                        </button>
                      ))}
                    </div>
                    <SubstitutePicker
                      selectedPlayer={selectedPlayer}
                      unassignedPlayers={unassignedPlayers}
                      unassignedMembers={data.unassignedMembers || []}
                      busy={busy}
                      onPick={(candidate) => pickSubstitute(group, candidate)}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {!group.playerIds.length && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run({ action: 'remove-group', groupId: group.id }, 'Empty fourball removed.')}>
              Remove this fourball
            </button>
          )}
          {group.playerIds.length < 4 && (
            <button type="button" className="btn ghost" disabled={busy} onClick={() => run({ action: 'fill-ghost', groupId: group.id }, 'Ghost player added.')}>
              Fill a gap with a Ghost
            </button>
          )}
        </div>
      ))}

      {confirm && (
        <div className="card stack confirm-box">
          <h3>Confirm this change</h3>
          <p>{confirm.message}</p>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => run({ ...confirm.body, confirm: true }, confirm.success)}
          >
            Confirm and keep other scores
          </button>
          <button type="button" className="btn ghost" onClick={() => setConfirm(null)}>Keep the player</button>
        </div>
      )}
    </div>
  );
}
