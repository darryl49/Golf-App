import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import {
  assignBodyFromCandidate,
  emptySlotLabel,
  slotPickerCandidates,
} from './fourballPicker.js';
import {
  filterByName,
  substituteCandidates,
  waitingRosterMembers,
} from './rosterFilter.js';
import { playingHandicapLabel } from './handicapFormat.js';
import PairPicker from './PairPicker.jsx';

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

function SlotPlayerPicker({
  slotLabel,
  query,
  onQuery,
  candidates,
  busy,
  onPick,
  onCancel,
}) {
  return (
    <div
      className="stack slot-picker"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <div className="spread">
        <h4>Pick a player for {slotLabel}</h4>
        <button type="button" className="chip" onClick={onCancel}>Cancel</button>
      </div>
      <label className="field">Choose a player
        <select
          defaultValue=""
          disabled={busy || !candidates.length}
          aria-label={`Choose a player for ${slotLabel}`}
          onChange={(event) => {
            const candidate = candidates.find((item) => item.key === event.target.value);
            event.target.value = '';
            if (candidate) onPick(candidate);
          }}
        >
          <option value="">{candidates.length ? 'Choose a player' : 'No players available'}</option>
          {candidates.map((candidate) => (
            <option key={candidate.key} value={candidate.key}>
              {candidate.name}{candidate.isGhost ? ' · Ghost' : ''} · Index {candidate.handicapIndex}
              {candidate.kind === 'member' ? ' · Society roster' : ''}
            </option>
          ))}
        </select>
      </label>
      <label className="field">Search players by name
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search players by name"
          aria-label="Search players by name"
        />
      </label>
      {!candidates.length && (
        <p className="muted">
          {query.trim()
            ? 'No player matches that name.'
            : 'No unassigned players or Society roster members are available. Drop a player or add a guest.'}
        </p>
      )}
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
            {candidate.kind === 'member' ? ' · Society roster' : ' · This round'}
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
  const [picker, setPicker] = useState(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerRef = useRef(null);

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
  const pickerCandidates = useMemo(
    () => slotPickerCandidates({
      unassignedPlayers,
      unassignedMembers: data.unassignedMembers || [],
      query: pickerQuery,
    }),
    [unassignedPlayers, data.unassignedMembers, pickerQuery],
  );

  const selectedPlayer = useMemo(() => {
    if (!selected) return null;
    if (selected.playerId) {
      const player = (data.players || []).find((item) => item.id === selected.playerId);
      return player ? { ...player, ...selected, name: player.name } : selected;
    }
    return selected;
  }, [selected, data.players]);

  useEffect(() => {
    if (!picker) return undefined;
    const node = pickerRef.current;
    if (node) node.scrollIntoView({ block: 'nearest' });
    return undefined;
  }, [picker]);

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

  const closePicker = () => {
    setPicker(null);
    setPickerQuery('');
  };

  const openSlotPicker = (groupId, slot) => {
    setTargetGroupId(groupId);
    setSelected(null);
    setPicker({ groupId, slot });
    setPickerQuery('');
  };

  const assignCandidate = async (candidate, groupId, slot) => {
    const body = assignBodyFromCandidate(candidate, groupId, slot);
    if (candidate?.playerId && candidate?.assignedGroupId && candidate.assignedGroupId !== groupId) {
      body.action = 'move';
      body.fromGroupId = candidate.assignedGroupId;
      body.toGroupId = groupId;
    } else if (candidate?.playerId && candidate?.assignedGroupId === groupId) {
      setSelected(null);
      closePicker();
      return null;
    }
    const payload = await run(body, 'Fourball updated. Handicaps are ready.');
    if (payload) {
      setSelected(null);
      closePicker();
    }
    return payload;
  };

  const assignSelected = async (groupId, slot) => {
    if (!selected) {
      openSlotPicker(groupId, slot);
      return;
    }
    await assignCandidate(selected, groupId, slot);
  };

  const pickFromList = async (candidate) => {
    if (picker) {
      await assignCandidate(candidate, picker.groupId, picker.slot);
      return;
    }
    setSelected(candidate);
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

  const addFourball = async () => {
    const previousIds = new Set((data.groups || []).map((group) => group.id));
    const payload = await run({ action: 'add-group' }, 'Fourball added. Pick a player for the empty slot.');
    const added = payload?.groups?.find((group) => !previousIds.has(group.id));
    if (!added) return;
    setTargetGroupId(added.id);
    setSelected(null);
    setPicker({ groupId: added.id, slot: 0 });
    setPickerQuery('');
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="spread">
          <h3>Fourball allocation</h3>
          <span className="badge">{data.round.status === 'setup' ? 'Setup' : 'Live'}</span>
        </div>
        <p className="muted">
          Tap an empty slot to pick a player, or tap a player then tap a slot. Playing Handicaps use this round’s course, tee and allowance.
          {pairFormat ? ' Select Pair 1 and Pair 2 inside each fourball, and add a side competition if you want one.' : ' You can also set Pair 1 and Pair 2 and choose a side competition for the fourball.'}
        </p>
        <div className="pill-row">
          <button type="button" className="chip" disabled={busy} onClick={addFourball}>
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
                closePicker();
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
            disabled={busy}
            onClick={() => pickFromList({ ...player, playerId: player.id, kind: 'player', id: player.id })}
          >
            <strong>{player.name}{player.isGhost ? ' · Ghost' : ''}</strong>
            <span className="desc">Index {player.handicapIndex} · Course {player.courseHandicap} · {playingHandicapLabel(player)}</span>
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
                    disabled={busy}
                    onClick={() => pickFromList({ ...member, source: 'roster', kind: 'member', id: member.memberId })}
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
              slot: picker?.groupId === targetGroupId ? picker.slot : undefined,
              name: guest.name.trim(),
              handicapIndex: Number(guest.handicapIndex) || 18,
            }, 'Guest added to the fourball.');
            if (payload) {
              setGuest({ name: '', handicapIndex: 18 });
              closePicker();
            }
          }}
        >
          Add guest to selected fourball
        </button>
      </div>

      {data.groups.map((group) => (
        <div
          className={`card stack ${targetGroupId === group.id ? 'group-active' : ''}`}
          key={group.id}
          id={`fourball-${group.id}`}
        >
          <div className="spread">
            <h3>{group.name}</h3>
            <span className="badge">{group.playerIds.length}/4</span>
          </div>
          <PairPicker
            code={code}
            data={data}
            group={group}
            setData={setData}
            setMessage={setMessage}
          />
          {(group.slots || []).map((slot) => {
            const player = slot.playerId ? data.players.find((item) => item.id === slot.playerId) : null;
            const pickerOpen = picker?.groupId === group.id && picker?.slot === slot.slot && !slot.playerId;
            return (
              <div className="slot-row" key={`${group.id}-${slot.slot}`} ref={pickerOpen ? pickerRef : null}>
                <button
                  type="button"
                  className={`slot-btn ${selected?.playerId && selected.playerId === slot.playerId ? 'selected' : ''} ${!slot.playerId ? 'empty' : ''} ${pickerOpen ? 'selected' : ''}`}
                  onClick={() => {
                    setTargetGroupId(group.id);
                    if (!slot.playerId) {
                      assignSelected(group.id, slot.slot);
                      return;
                    }
                    closePicker();
                    setSelected({ ...player, playerId: player.id, assignedGroupId: group.id, slot: slot.slot });
                  }}
                >
                  <strong>
                    {slot.playerId
                      ? `${pairFormat || slot.label ? `${slot.label} · ` : ''}${playerLabel(player)}`
                      : emptySlotLabel(slot, pairFormat)}
                  </strong>
                  {player && (
                    <span className="desc">
                      Course {player.courseHandicap} · {playingHandicapLabel(player)}
                      {player.scoreCount ? ` · ${player.scoreCount} scores` : ''}
                    </span>
                  )}
                  {!player && !pickerOpen && (
                    <span className="desc">{selected ? `Place ${selected.name}` : 'Tap to choose a player'}</span>
                  )}
                </button>
                {pickerOpen && (
                  <SlotPlayerPicker
                    slotLabel={slot.label || 'this slot'}
                    query={pickerQuery}
                    onQuery={setPickerQuery}
                    candidates={pickerCandidates}
                    busy={busy}
                    onPick={(candidate) => assignCandidate(candidate, group.id, slot.slot)}
                    onCancel={closePicker}
                  />
                )}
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
