import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, loadSession, saveSession } from './api.js';
import CoursePicker from './CoursePicker.jsx';
import {
  DEFAULT_COURSE_ID,
  FORMAT_CARDS,
  formatPayload,
  needsDriveControl,
  syncFormatText,
} from './formatSetup.js';
import FormatRuleControls from './FormatRuleControls.jsx';
import { SocietyIndexEditor } from './HandicapEditor.jsx';
import { formatHandicapIndex } from './handicapFormat.js';
import TeePicker from './TeePicker.jsx';
import { defaultTeeId } from './teeFormat.js';
import { rememberOrganiserUnlock, rememberSocietyUnlock, societyUnlockFor } from './unlockStore.js';

import { Wordmark } from './brand/Logo.jsx';
import {
  IconGroups,
  IconLeaderboard,
  IconOrganiser,
  IconScorecard,
} from './brand/Icons.jsx';

function useSocietySession() {
  const [session, setSession] = useState(() => loadSession());
  const update = (next) => {
    const merged = { ...(loadSession() || {}), ...next };
    saveSession(merged);
    setSession(merged);
  };
  return { session, update };
}

function SocietyShell({ children, dark }) {
  const { code } = useParams();
  const path = window.location.pathname;
  const items = [
    ['season', 'Season', 'Season standings', IconLeaderboard],
    ['roster', 'Roster', 'Society roster', IconGroups],
    ['rounds', 'Rounds', 'Season rounds', IconScorecard],
    ['admin', 'Admin', 'Society admin', IconOrganiser],
  ];
  return (
    <div className={`app-shell ${dark ? 'dark' : ''}`}>
      {children}
      <nav className="bottom-nav society-nav">
        {items.map(([item, label, aria, Icon]) => (
          <Link
            key={item}
            to={`/s/${code}/${item}`}
            aria-label={aria}
            className={path.endsWith(item) ? 'active' : ''}
          >
            <Icon />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function OptionCard({ selected, title, desc, onClick }) {
  return (
    <button type="button" className={`option ${selected ? 'selected' : ''}`} onClick={onClick}>
      <span className="radio" />
      <span>
        <strong>{title}</strong>
        {desc && <span className="desc">{desc}</span>}
      </span>
    </button>
  );
}

export function CreateSocietyPage() {
  const navigate = useNavigate();
  const { update } = useSocietySession();
  const yearNow = new Date().getFullYear();
  const [form, setForm] = useState({
    name: '',
    seasonYear: yearNow,
    pin: '',
    scoringRule: 'all',
    bestN: 6,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const created = await api.createSociety({
        name: form.name || 'Golf society',
        seasonYear: Number(form.seasonYear) || yearNow,
        pin: form.pin || undefined,
        scoringRule: form.scoringRule,
        bestN: form.scoringRule === 'best_n' ? Number(form.bestN) || 6 : undefined,
      });
      rememberSocietyUnlock(created.code, { token: created.organiserToken, pin: created.pin });
      update({
        societyCode: created.code,
        societyAdminToken: created.organiserToken,
        demoSocietyPin: created.pin,
      });
      navigate(`/s/${created.code}/admin`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="light-screen">
      <Link to="/" className="muted" style={{ textDecoration: 'none', minHeight: 48, display: 'inline-flex', alignItems: 'center' }}>Back</Link>
      <h1 className="screen-title">Create a society</h1>
      <div className="card stack">
        <label className="field">Society name
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Paphos Golf Society" />
        </label>
        <label className="field">Season year
          <input type="number" value={form.seasonYear} onChange={(e) => setForm({ ...form, seasonYear: e.target.value })} />
        </label>
        <label className="field">Society Admin PIN
          <input value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} placeholder="Optional 4 digits" />
        </label>
      </div>
      <div className="card stack">
        <h3>Season scoring</h3>
        <OptionCard
          selected={form.scoringRule === 'all'}
          title="All rounds count"
          desc="Every round of the year feeds the Order of Merit."
          onClick={() => setForm({ ...form, scoringRule: 'all' })}
        />
        <OptionCard
          selected={form.scoringRule === 'best_n'}
          title="Best N to count"
          desc="Keep each player’s strongest rounds only, such as Best 15 to count."
          onClick={() => setForm({ ...form, scoringRule: 'best_n' })}
        />
        {form.scoringRule === 'best_n' && (
          <label className="field">Best rounds to count
            <input type="number" min="1" max="30" value={form.bestN} onChange={(e) => setForm({ ...form, bestN: e.target.value })} />
          </label>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={busy} onClick={create}>Create the society</button>
    </div>
  );
}

function useSociety(code, year) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const refresh = async () => {
    try {
      const payload = await api.society(code, year);
      setData(payload);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };
  useEffect(() => {
    refresh();
  }, [code, year]);
  return { data, error, refresh, setData };
}

export function SocietySeasonPage() {
  const { code } = useParams();
  const { session } = useSocietySession();
  const [year, setYear] = useState(null);
  const [metric, setMetric] = useState('points');
  const [openId, setOpenId] = useState(null);
  const { data, error } = useSociety(code, year);
  const season = data?.season;

  useEffect(() => {
    if (!year && data?.society?.seasonYear) setYear(data.society.seasonYear);
  }, [data, year]);

  if (error) {
    return <SocietyShell dark><div className="page dark"><p className="error">{error}</p><Link to="/">Home</Link></div></SocietyShell>;
  }
  if (!data || !season) {
    return <SocietyShell dark><div className="page dark"><p>Loading season standings</p></div></SocietyShell>;
  }

  const years = season.years?.length ? season.years : [season.year];

  return (
    <SocietyShell dark>
      <div className="page dark stack">
        <div className="leader-head">
          <div className="spread">
            <Wordmark main="#FFFFFF" ring="#FF7A52" />
            <Link to="/" style={{ color: '#B9C9BD', textDecoration: 'none', fontWeight: 600, minHeight: 48, display: 'inline-flex', alignItems: 'center' }}>Home</Link>
          </div>
          <h1 className="screen-title" style={{ color: '#FFFFFF', marginTop: 16 }}>{season.orderOfMeritTitle || season.headline}</h1>
          <p className="muted">{data.society.name} · {season.scoringRuleLabel}</p>
          {season.orderOfMeritTitle && <p className="muted">{season.headline}</p>}
          {season.asOfLabel && <p className="muted">Standings as of {season.asOfLabel}</p>}
          <p className="muted">{season.pointsLegend || '1st +7 · 2nd +5 · 3rd +3 · Field +1 · Last −2'}</p>
        </div>

        <div className="round-switch">
          {years.map((item) => (
            <button key={item} className={`chip ${Number(year || season.year) === item ? 'active' : ''}`} onClick={() => setYear(item)}>
              {item}
            </button>
          ))}
        </div>

        <div className="round-switch">
          <button className={`chip ${metric === 'points' ? 'active' : ''}`} onClick={() => setMetric('points')}>Season points</button>
          <button className={`chip ${metric === 'stableford' ? 'active' : ''}`} onClick={() => setMetric('stableford')}>Stableford</button>
        </div>

        <div>
          {season.entries.map((entry) => {
            const score = metric === 'stableford' ? entry.stablefordTotal : entry.seasonPoints;
            const open = openId === entry.id;
            return (
              <div key={entry.id}>
                <button type="button" className="leader-row season-row" onClick={() => setOpenId(open ? null : entry.id)}>
                  <div className="pos">{entry.position}</div>
                  <div>
                    <strong>{entry.name}</strong>
                    <div className="muted">
                      Qualifiers {entry.qualifiersLabel || entry.roundsPlayed}
                      {` · Gross ${entry.grossPoints ?? entry.seasonPoints}`}
                      {` · Penalties ${entry.penalties ?? 0}`}
                      {metric === 'stableford' ? ` · Avg ${entry.stablefordAverage}` : ''}
                    </div>
                  </div>
                  <div className={`leader-score ${entry.position === 1 ? 'lead' : ''} ${score < 0 ? 'negative' : ''}`}>{score}</div>
                </button>
                {open && (
                  <div className="season-history">
                    <p className="muted">{entry.name} · {season.year} rounds</p>
                    {entry.baseline && (
                      <div className="history-row">
                        <div className="history-main">
                          <strong>Opening Order of Merit</strong>
                          <div className="muted">
                            Qualifiers {entry.baseline.qualifiersPlayed}
                            {entry.baseline.countedRounds < entry.baseline.qualifiersPlayed ? ` (${entry.baseline.countedRounds})` : ''}
                            {` · Gross ${entry.baseline.grossPoints} · Penalties ${entry.baseline.penalties}`}
                          </div>
                        </div>
                        <div className="history-score">
                          <span>{entry.baseline.totalPoints} pts</span>
                        </div>
                      </div>
                    )}
                    {entry.history.map((row) => (
                      <Link key={row.roundId} to={`/e/${row.eventCode}/leaderboard`} className="history-row">
                        <div className="history-main">
                          <strong>{row.playedOnLabel}</strong>
                          <div className="muted">{row.courseName} · {row.formatName}</div>
                        </div>
                        <div className="history-score">
                          <span>{row.placeLabel || `Pos ${row.position}`} · {row.seasonPointsText || `${row.seasonPointsLabel || row.seasonPoints} pts`}</span>
                          <span>{row.roundScore}</span>
                        </div>
                      </Link>
                    ))}
                    {!entry.history.length && !entry.baseline && <p className="muted">No rounds played this year.</p>}
                  </div>
                )}
              </div>
            );
          })}
          {!season.entries.length && <p className="muted">Add players to the roster to start the season table.</p>}
        </div>

        <div>
          <h2 className="screen-title" style={{ fontSize: 28, color: '#fff' }}>Season rounds</h2>
          {season.rounds.map((round) => (
            <Link key={round.id} to={`/e/${round.eventCode}/leaderboard`} className="history-row">
              <div>
                <strong>{round.playedOnLabel}</strong>
                <div className="muted">{round.courseName} · {round.formatName}</div>
              </div>
              <div className="muted">{round.winnerName ? `${round.winnerName} won` : 'In play'}</div>
            </Link>
          ))}
          {!season.rounds.length && (
            <p className="muted">
              {season.orderOfMerit
                ? `Opening ${season.year} Order of Merit is on the table. New FOREmat rounds will add to these standings.`
                : `No rounds played in ${season.year}.`}
            </p>
          )}
        </div>
        {session?.societyCode === code && session?.societyAdminToken && (
          <Link to={`/s/${code}/admin`} className="btn" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Open society admin</Link>
        )}
      </div>
    </SocietyShell>
  );
}

export function SocietyRosterPage() {
  const { code } = useParams();
  const { session } = useSocietySession();
  const { data, error, setData } = useSociety(code);
  const [message, setMessage] = useState('');
  const unlocked = Boolean(
    (session?.societyAdminToken && session?.societyCode === code)
    || societyUnlockFor(code)?.token,
  );
  if (error) return <SocietyShell><div className="page"><p className="error">{error}</p></div></SocietyShell>;
  if (!data) return <SocietyShell><div className="page"><p>Loading roster</p></div></SocietyShell>;
  return (
    <SocietyShell>
      <div className="page stack">
        <h1 className="screen-title">Society roster</h1>
        <p className="muted">{data.society.name} · Join code {data.society.code}</p>
        <p className="muted">{data.members.length} player{data.members.length === 1 ? '' : 's'}.</p>
        <p className="muted">
          {unlocked
            ? 'Edit a Handicap Index here. The latest round and any round still in setup pick up the new index. Earlier rounds keep their original index.'
            : 'Unlock Society admin to edit a Handicap Index on this roster. On the course, open the round Handicap tab to amend an index straight away.'}
        </p>
        <p className="muted">Players stay on this roster and in the season history unless the Admin removes them.</p>
        {data.members.map((member) => (
          <div className="card stack" key={member.id}>
            <div>
              <strong>{member.name}</strong>
              <div className="muted">Index {formatHandicapIndex(member.handicapIndex)}{member.gender ? ` · ${member.gender}` : ''}</div>
            </div>
            {unlocked && (
              <SocietyIndexEditor
                member={member}
                onSave={async (handicapIndex) => {
                  setData(await api.updateMember(code, member.id, { handicapIndex }));
                  setMessage(`${member.name} Handicap Index updated.`);
                }}
              />
            )}
          </div>
        ))}
        {!data.members.length && <p className="muted">No players on the roster yet.</p>}
        {message && <p className="success">{message}</p>}
        {!unlocked && <Link to={`/s/${code}/admin`} className="btn ghost" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Unlock Society admin</Link>}
        <Link to={`/s/${code}/season`} className="btn" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>View season standings</Link>
      </div>
    </SocietyShell>
  );
}

export function SocietyRoundsPage() {
  const { code } = useParams();
  const { data, error } = useSociety(code);
  if (error) return <SocietyShell><div className="page"><p className="error">{error}</p></div></SocietyShell>;
  if (!data) return <SocietyShell><div className="page"><p>Loading rounds</p></div></SocietyShell>;
  return (
    <SocietyShell>
      <div className="page stack">
        <h1 className="screen-title">Season rounds</h1>
        <p className="muted">{data.society.name}</p>
        {data.rounds.map((round) => (
          <Link key={round.id} to={`/e/${round.eventCode}/leaderboard`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
            <strong>{round.playedOnLabel}</strong>
            <div className="muted">{round.courseName} · {round.formatName}</div>
            <div className="muted">{round.winnerName ? `${round.winnerName} won` : 'Scores still coming in'}</div>
          </Link>
        ))}
        {!data.rounds.length && <p className="muted">No society rounds yet.</p>}
      </div>
    </SocietyShell>
  );
}

export function SocietyAdminPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { session, update } = useSocietySession();
  const { data, error, setData } = useSociety(code);
  const [pin, setPin] = useState('');
  const [message, setMessage] = useState('');
  const [memberForm, setMemberForm] = useState({ name: '', handicapIndex: 18, gender: '', defaultTee: '' });
  const [confirmRemove, setConfirmRemove] = useState(null);
  const remembered = societyUnlockFor(code);
  const unlocked = Boolean(
    (session?.societyAdminToken && session?.societyCode === code)
    || remembered?.token,
  );

  useEffect(() => {
    if (remembered?.token && !(session?.societyAdminToken && session?.societyCode === code)) {
      update({
        societyCode: code,
        societyAdminToken: remembered.token,
        demoSocietyPin: remembered.pin || session?.demoSocietyPin,
      });
    }
  }, [code, remembered?.token]);

  const unlock = async () => {
    try {
      const res = await api.unlockSociety(code, pin);
      rememberSocietyUnlock(code, { token: res.organiserToken, pin });
      update({ societyCode: code, societyAdminToken: res.organiserToken, demoSocietyPin: pin });
      setMessage('Society admin unlocked.');
    } catch (err) {
      setMessage(err.message);
    }
  };

  if (error) return <SocietyShell><div className="page"><p className="error">{error}</p></div></SocietyShell>;
  if (!data) return <SocietyShell><div className="page"><p>Loading admin</p></div></SocietyShell>;

  return (
    <SocietyShell>
      <div className="page stack">
        <h1 className="screen-title">Society admin</h1>
        <p className="muted">{data.society.name} · Join code {data.society.code}</p>
        {!unlocked && (
          <div className="card stack">
            <h3>Enter the Society Admin PIN</h3>
            {session?.demoSocietyPin && session?.societyCode === code && <p className="muted">Demo PIN {session.demoSocietyPin}</p>}
            <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" />
            <button className="btn" onClick={unlock}>Unlock</button>
            {message && <p>{message}</p>}
          </div>
        )}

        {unlocked && (
          <>
            <div className="card stack">
              <h3>Add a player</h3>
              <p className="muted">Players stay on the roster for the full year unless you remove them.</p>
              <label className="field">Player name
                <input value={memberForm.name} onChange={(e) => setMemberForm({ ...memberForm, name: e.target.value })} />
              </label>
              <label className="field">WHS Handicap Index
                <input type="number" step="0.1" value={memberForm.handicapIndex} onChange={(e) => setMemberForm({ ...memberForm, handicapIndex: e.target.value })} />
              </label>
              <label className="field">Gender
                <select value={memberForm.gender} onChange={(e) => setMemberForm({ ...memberForm, gender: e.target.value })}>
                  <option value="">Optional</option>
                  <option value="Men">Men</option>
                  <option value="Women">Women</option>
                </select>
              </label>
              <label className="field">Default tee
                <input value={memberForm.defaultTee} onChange={(e) => setMemberForm({ ...memberForm, defaultTee: e.target.value })} placeholder="yellow-men" />
              </label>
              <button className="btn" onClick={async () => {
                try {
                  setData(await api.addMember(code, memberForm));
                  setMemberForm({ name: '', handicapIndex: 18, gender: '', defaultTee: '' });
                  setMessage('Player added to the roster.');
                } catch (err) {
                  setMessage(err.message);
                }
              }}>Add player</button>
            </div>

            <div className="card stack">
              <h3>Roster</h3>
              {data.members.map((member) => (
                <div className="stack" key={member.id} style={{ paddingBottom: 8, borderBottom: '1px solid #B9C9BD' }}>
                  <div className="spread">
                    <div>
                      <strong>{member.name}</strong>
                      <div className="muted">Index {formatHandicapIndex(member.handicapIndex)}</div>
                    </div>
                  </div>
                  <SocietyIndexEditor
                    member={member}
                    onSave={async (handicapIndex) => {
                      setData(await api.updateMember(code, member.id, { handicapIndex }));
                      setMessage('Handicap Index updated. The latest round and setup rounds use the new index. Earlier rounds keep their original index.');
                    }}
                  />
                  <button className="btn ghost" onClick={() => setConfirmRemove(member)}>Remove</button>
                  {confirmRemove?.id === member.id && (
                    <div className="stack">
                      <p>Remove {member.name} from the society roster? Their past round scores stay on the old cards.</p>
                      <button className="btn" onClick={async () => {
                        setData(await api.removeMember(code, member.id));
                        setConfirmRemove(null);
                        setMessage(`${member.name} removed from the roster.`);
                      }}>Confirm remove</button>
                      <button className="btn ghost" onClick={() => setConfirmRemove(null)}>Keep player</button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <button className="btn" onClick={() => navigate(`/s/${code}/start`)}>Start a society round</button>
            {message && <p className="success">{message}</p>}
          </>
        )}
      </div>
    </SocietyShell>
  );
}

export function SocietyStartRoundPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { session, update } = useSocietySession();
  const { data, error } = useSociety(code);
  const [courses, setCourses] = useState([]);
  const [selected, setSelected] = useState([]);
  const [pin, setPin] = useState('');
  const [form, setForm] = useState({
    name: '',
    courseId: DEFAULT_COURSE_ID,
    teeId: 'yellow-men',
    formatText: 'Singles Stableford, 95% handicap',
    playedOn: new Date().toISOString().slice(0, 10),
    blackoutAfterHole: 15,
  });
  const [preview, setPreview] = useState(null);
  const [allowance, setAllowance] = useState(95);
  const [minDrives, setMinDrives] = useState(0);
  const [scrambleUseTeamSplit, setScrambleUseTeamSplit] = useState(true);
  const [message, setMessage] = useState('');
  const remembered = societyUnlockFor(code);
  const unlocked = Boolean(
    (session?.societyAdminToken && session?.societyCode === code)
    || remembered?.token,
  );

  useEffect(() => {
    api.courses().then((d) => {
      setCourses(d.courses);
      const course = d.courses.find((item) => item.id === DEFAULT_COURSE_ID) || d.courses[0];
      if (course) {
        setForm((current) => ({
          ...current,
          courseId: d.courses.some((item) => item.id === current.courseId) ? current.courseId : course.id,
          teeId: current.teeId || defaultTeeId(course),
        }));
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (remembered?.token && !(session?.societyAdminToken && session?.societyCode === code)) {
      update({
        societyCode: code,
        societyAdminToken: remembered.token,
        demoSocietyPin: remembered.pin || session?.demoSocietyPin,
      });
    }
  }, [code, remembered?.token]);

  useEffect(() => {
    if (data?.members?.length && !selected.length) {
      setSelected(data.members.map((m) => m.id));
    }
  }, [data, selected.length]);

  useEffect(() => {
    if (!form.formatText) return undefined;
    const t = setTimeout(() => {
      api.parseFormat(form.formatText).then((d) => {
        setPreview(d.format);
        setAllowance(d.format.allowancePercent);
        setMinDrives(d.format.minDrives ?? 0);
        setScrambleUseTeamSplit(d.format.family === 'scramble' ? d.format.scrambleUseTeamSplit !== false : true);
      }).catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [form.formatText]);

  const allSelected = useMemo(
    () => data?.members?.length && selected.length === data.members.length,
    [data, selected],
  );

  const applyCreateRules = async (next) => {
    const family = preview?.family;
    const nextAllowance = next.allowance ?? allowance;
    const nextDrives = next.minDrives ?? minDrives;
    const nextSplit = next.scrambleUseTeamSplit ?? scrambleUseTeamSplit;
    const synced = syncFormatText(form.formatText, {
      allowance: nextAllowance,
      minDrives: nextDrives,
      scrambleUseTeamSplit: nextSplit,
      family,
    });
    setForm((current) => ({ ...current, formatText: synced }));
    setAllowance(nextAllowance);
    setMinDrives(nextDrives);
    setScrambleUseTeamSplit(nextSplit);
    const parsed = await api.parseFormat(synced, {
      handicapAllowance: family === 'scramble' && nextSplit ? undefined : nextAllowance,
      minDrivesPerPlayer: needsDriveControl(preview) ? nextDrives : undefined,
      scrambleUseTeamSplit: family === 'scramble' ? nextSplit : undefined,
    });
    setPreview(parsed.format);
  };

  if (error) return <SocietyShell><div className="page"><p className="error">{error}</p></div></SocietyShell>;
  if (!data) return <SocietyShell><div className="page"><p>Loading roster</p></div></SocietyShell>;
  if (!unlocked) {
    return (
      <SocietyShell>
        <div className="page stack">
          <h1 className="screen-title">Start a round</h1>
          <div className="card stack">
            <h3>Enter the Society Admin PIN</h3>
            {session?.demoSocietyPin && session?.societyCode === code && <p className="muted">Demo PIN {session.demoSocietyPin}</p>}
            <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" />
            <button className="btn" onClick={async () => {
              try {
                const res = await api.unlockSociety(code, pin);
                rememberSocietyUnlock(code, { token: res.organiserToken, pin });
                update({ societyCode: code, societyAdminToken: res.organiserToken, demoSocietyPin: pin });
                setMessage('');
              } catch (err) {
                setMessage(err.message);
              }
            }}>Unlock</button>
            {message && <p className="error">{message}</p>}
          </div>
        </div>
      </SocietyShell>
    );
  }

  const toggle = (id) => {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  return (
    <SocietyShell>
      <div className="page stack">
        <h1 className="screen-title">Who is playing</h1>
        <p className="muted">Tick the society members playing this week. Names and Handicap Indexes go straight into the round.</p>
        <button className="btn ghost" onClick={() => setSelected(allSelected ? [] : data.members.map((m) => m.id))}>
          {allSelected ? 'Clear all' : 'Select all'}
        </button>
        {data.members.map((member) => (
          <OptionCard
            key={member.id}
            selected={selected.includes(member.id)}
            title={member.name}
            desc={`Handicap index ${formatHandicapIndex(member.handicapIndex)}`}
            onClick={() => toggle(member.id)}
          />
        ))}
        <div className="card stack">
          <label className="field">Round name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Thursday society" />
          </label>
          <label className="field">Date
            <input type="date" value={form.playedOn} onChange={(e) => setForm({ ...form, playedOn: e.target.value })} />
          </label>
          <CoursePicker
            courses={courses}
            value={form.courseId}
            onChange={(courseId) => {
              const course = courses.find((item) => item.id === courseId);
              setForm({ ...form, courseId, teeId: defaultTeeId(course) });
            }}
          />
          <TeePicker
            tees={courses.find((course) => course.id === form.courseId)?.tees || []}
            value={form.teeId || defaultTeeId(courses.find((course) => course.id === form.courseId))}
            onChange={(teeId) => setForm({ ...form, teeId })}
          />
          <label className="field">Closing-holes blackout
            <select
              value={form.blackoutAfterHole ?? 'off'}
              onChange={(e) => setForm({ ...form, blackoutAfterHole: e.target.value === 'off' ? 'off' : Number(e.target.value) })}
            >
              <option value="off">Off</option>
              {[12, 13, 14, 15, 16].map((n) => <option key={n} value={n}>After hole {n}</option>)}
            </select>
          </label>
        </div>
        <div className="card stack">
          <h3>Format and allowance</h3>
          <p className="muted">These settings are saved on the round now, so Organiser does not ask for them again.</p>
          {FORMAT_CARDS.map((format) => (
            <OptionCard
              key={format.id}
              selected={form.formatText === format.text}
              title={format.name}
              desc={format.desc}
              onClick={() => setForm({ ...form, formatText: format.text })}
            />
          ))}
          <label className="field">Format
            <input value={form.formatText} onChange={(e) => setForm({ ...form, formatText: e.target.value })} />
          </label>
          {preview && (
            <FormatRuleControls
              format={preview}
              allowance={allowance}
              minDrives={minDrives}
              scrambleUseTeamSplit={scrambleUseTeamSplit}
              onAllowance={(value) => applyCreateRules({ allowance: value, scrambleUseTeamSplit: preview.family === 'scramble' ? false : scrambleUseTeamSplit })}
              onMinDrives={(value) => applyCreateRules({ minDrives: value })}
              onScrambleMode={(useSplit) => applyCreateRules({ scrambleUseTeamSplit: useSplit, allowance: useSplit ? 100 : allowance })}
            />
          )}
          {preview && (
            <div className="stack preview">
              <h3>How this round will score</h3>
              <ul>
                {preview.preview.map((line) => <li key={line}>{line}</li>)}
              </ul>
            </div>
          )}
        </div>
        {message && <p className="error">{message}</p>}
        <button className="btn" disabled={!selected.length || !preview} onClick={async () => {
          try {
            const payload = await api.startSocietyRound(code, {
              ...form,
              ...formatPayload({
                text: form.formatText,
                preview,
                allowance,
                minDrives,
                scrambleUseTeamSplit,
              }),
              blackoutAfterHole: form.blackoutAfterHole === 'off' ? 'off' : Number(form.blackoutAfterHole),
              memberIds: selected,
            });
            rememberOrganiserUnlock(payload.round.code, { token: payload.round.organiserToken, pin: payload.round.pin });
            update({
              code: payload.round.code,
              organiserToken: payload.round.organiserToken,
              demoPin: payload.round.pin,
              societyCode: code,
              societyAdminToken: session?.societyAdminToken || remembered?.token,
              groupId: null,
              playerId: null,
              roundId: payload.round.roundId || null,
            });
            navigate(`/e/${payload.round.code}/organiser`);
          } catch (err) {
            setMessage(err.message);
          }
        }}>Set up the round</button>
      </div>
    </SocietyShell>
  );
}
