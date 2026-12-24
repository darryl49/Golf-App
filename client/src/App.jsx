import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, clearSession, loadSession, saveSession } from './api.js';
import { isTypingTarget, sessionForRoute, shouldSkipEventRefresh } from './eventRefresh.js';
import {
  asArray,
  clampHole,
  displayedGross,
  holeScorePayload,
  nextGrossValue,
  resolveScorecardGroup,
  resolveTeeHole,
  scorecardLoadState,
  scorecardPlayers,
} from './scorecardState.js';
import { FlagMark, Wordmark } from './brand/Logo.jsx';
import {
  CreateSocietyPage,
  SocietyAdminPage,
  SocietyRosterPage,
  SocietyRoundsPage,
  SocietySeasonPage,
  SocietyStartRoundPage,
} from './Society.jsx';
import FourballBoard from './FourballBoard.jsx';
import HandicapEditor from './HandicapEditor.jsx';
import TeePicker from './TeePicker.jsx';
import { formatHandicapIndex, playingHandicapLabel } from './handicapFormat.js';
import { defaultTeeId, formatCourseTeeBanner, playerTeeBadge } from './teeFormat.js';
import PairPicker from './PairPicker.jsx';
import ScoreSymbol from './brand/ScoreSymbol.jsx';
import {
  IconGroups,
  IconHandicaps,
  IconLeaderboard,
  IconLock,
  IconMinus,
  IconOrganiser,
  IconPlus,
  IconScorecard,
} from './brand/Icons.jsx';

const FORMAT_CARDS = [
  { id: 'stableford-singles', name: 'Singles Stableford', text: 'Singles Stableford, 95% handicap', desc: 'Each player scores their own Stableford points.' },
  { id: 'betterball', name: 'Fourball betterball', text: 'Fourball betterball Stableford, 85% handicap, best 1 counts', desc: 'Best Stableford score in the fourball counts.' },
  { id: 'pairs-betterball', name: 'Pairs betterball Stableford', text: 'Pairs betterball Stableford, 4BBB, A&B vs C&D, 85% handicap', desc: 'Pairs play their own ball; the better Stableford score counts on every hole.' },
  { id: 'best-two', name: 'Fourball best 2 Stableford', text: 'Fourball best 2 Stableford, 85% handicap, best two scores count', desc: 'Fourball team play; the best two Stableford scores count on every hole.' },
  { id: 'shambles', name: 'Fourball Shambles', text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count', desc: 'Pick a drive, then best two Stableford scores count.' },
  { id: 'shambles-par3', name: 'Shambles and par 3s', text: '4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s', desc: 'Best two count, and all four count on par 3s.' },
  { id: 'vegas', name: 'Vegas pairs', text: 'Vegas pairs, A&B vs C&D, birdie flip, lowest total wins', desc: 'A and B versus C and D. Lowest total wins.' },
  { id: 'scramble', name: 'Texas Scramble', text: 'Texas scramble 4-ball, 25/20/15/10 team handicap, 3 drives each', desc: 'One team ball, with a shared team handicap.' },
  { id: 'waltz', name: 'Waltz 1-2-3', text: 'Waltz cha-cha-cha 1-2-3, 4-ball Stableford, 85% handicap', desc: 'One, then two, then three scores count.' },
  { id: 'yellow-ball', name: 'Yellow ball', text: 'Yellow ball, rotating player counts double Stableford plus best 1 other', desc: 'The Yellow ball score counts double each hole.' },
  { id: 'multiplier', name: 'Multiplier', text: 'Multiplier, multiply best 2 Stableford scores on each hole', desc: 'Best two Stableford scores are multiplied.' },
  { id: 'sixes', name: 'Sixes', text: '6-6-6 sixes, rotating pairs every 6 holes', desc: 'Pairs change every six holes.' },
  { id: 'medal', name: 'Strokeplay', text: 'Strokeplay medal, 95% handicap, lowest net wins', desc: 'Lowest net score wins.' },
];

function useSession() {
  const [session, setSession] = useState(() => loadSession());
  const update = (next) => {
    const merged = { ...(session || {}), ...next };
    saveSession(merged);
    setSession(merged);
  };
  const reset = () => {
    clearSession();
    setSession(null);
  };
  return { session, update, reset };
}

function useEvent(session, roundId) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const dataRef = useRef(null);
  const requestSeq = useRef(0);
  dataRef.current = data;

  const refresh = async () => {
    if (!session?.code) return;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (shouldSkipEventRefresh({ typing: isTypingTarget(active), hasData: Boolean(dataRef.current) })) return;
    const seq = ++requestSeq.current;
    try {
      const payload = await api.event(session.code, { roundId: roundId || session.roundId, groupId: session.groupId });
      if (seq !== requestSeq.current) return;
      setData(payload);
      setError('');
    } catch (err) {
      if (seq !== requestSeq.current) return;
      if (!dataRef.current) setError(err.message);
    }
  };

  useEffect(() => {
    setData(null);
    setError('');
    dataRef.current = null;
    requestSeq.current += 1;
    refresh();
    const timer = setInterval(refresh, 3500);
    return () => {
      requestSeq.current += 1;
      clearInterval(timer);
    };
  }, [session?.code, session?.groupId, session?.roundId, roundId]);

  return { data, error, refresh, setData };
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

const ALLOWANCE_PRESETS = [100, 95, 90, 85, 80, 75];
const DRIVE_PRESETS = [0, 2, 3, 4, 5];

function clampAllowanceValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function clampDriveValue(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(18, Math.round(n)));
}

function needsDriveControl(format) {
  return format?.family === 'shambles' || format?.family === 'scramble';
}

function syncFormatText(text, { allowance, minDrives, scrambleUseTeamSplit, family }) {
  let next = String(text || '').trim();
  if (family === 'scramble' && scrambleUseTeamSplit) {
    next = next.replace(/,?\s*\d{1,3}\s*%\s*(handicap)?/gi, '');
    if (!/25\s*\/\s*20\s*\/\s*15\s*\/\s*10/.test(next) && !/35\s*\/\s*15/.test(next) && !/30\s*\/\s*20\s*\/\s*10/.test(next)) {
      next = `${next.replace(/[,\s]+$/, '')}, 25/20/15/10 team handicap`;
    }
  } else if (allowance != null) {
    if (/\d{1,3}\s*%/.test(next)) next = next.replace(/\d{1,3}\s*%/, `${allowance}%`);
    else next = `${next.replace(/[,\s]+$/, '')}, ${allowance}% handicap`;
  }

  if (family === 'shambles' || family === 'scramble') {
    if (Number(minDrives) === 0) {
      if (/\d+\s*drives?( each)?/i.test(next)) next = next.replace(/\d+\s*drives?( each)?/i, 'no minimum drives');
      else if (!/no minimum drives/i.test(next)) next = `${next.replace(/[,\s]+$/, '')}, no minimum drives`;
    } else if (minDrives != null) {
      if (/\d+\s*drives?/i.test(next)) next = next.replace(/\d+\s*drives?/i, `${minDrives} drives`);
      else if (/no minimum drives/i.test(next)) next = next.replace(/no minimum drives/i, `${minDrives} drives each`);
      else next = `${next.replace(/[,\s]+$/, '')}, ${minDrives} drives each`;
    }
  }

  return next.replace(/\s+,/g, ',').replace(/,{2,}/g, ',').replace(/^,\s*/, '').trim();
}

function FormatRuleControls({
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

function courseMatchesQuery(course, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return [course?.name, course?.location, ...(course?.aliases || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function CoursePicker({ courses, value, onChange, label = 'Course' }) {
  const [query, setQuery] = useState('');
  const filtered = courses.filter((course) => courseMatchesQuery(course, query));
  const selectedVisible = filtered.some((course) => course.id === value);
  const selectValue = selectedVisible ? value : (filtered[0]?.id || '');

  const updateQuery = (nextQuery) => {
    setQuery(nextQuery);
    const nextFiltered = courses.filter((course) => courseMatchesQuery(course, nextQuery));
    if (nextFiltered.length && !nextFiltered.some((course) => course.id === value)) {
      onChange(nextFiltered[0].id);
    }
  };

  return (
    <div className="stack">
      <label className="field">Find a course
        <input
          value={query}
          onChange={(e) => updateQuery(e.target.value)}
          placeholder="Search Minthis, Paphos or a club name"
        />
      </label>
      <label className="field">{label}
        <select value={selectValue} onChange={(e) => onChange(e.target.value)} disabled={!filtered.length}>
          {filtered.map((course) => (
            <option key={course.id} value={course.id}>
              {course.location ? `${course.name} · ${course.location}` : course.name}
            </option>
          ))}
        </select>
      </label>
      {!filtered.length && <p className="muted">No course matches that search.</p>}
    </div>
  );
}

function Landing() {
  const navigate = useNavigate();
  const { update } = useSession();
  const [joinOpen, setJoinOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const startDemo = async () => {
    setBusy(true);
    setError('');
    try {
      const demo = await api.demo();
      update({ code: demo.code, demoPin: demo.pin, groupId: null, playerId: null, roundId: null });
      navigate(`/e/${demo.code}/join`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openDemoSeason = async () => {
    setBusy(true);
    setError('');
    try {
      const demo = await api.demoSociety();
      update({ societyCode: demo.code, demoSocietyPin: demo.pin });
      navigate(`/s/${demo.code}/season`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openWednesdayFiddle = async () => {
    setBusy(true);
    setError('');
    try {
      const society = await api.wednesdayFiddle();
      update({ societyCode: society.code, demoSocietyPin: society.pin });
      navigate(`/s/${society.code}/season`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const joinCode = async () => {
    const next = code.toUpperCase();
    try {
      const found = await api.lookupJoin(next);
      update({ code: found.type === 'event' ? found.code : undefined, societyCode: found.type === 'society' ? found.code : undefined });
      if (found.type === 'society') navigate(`/s/${found.code}/season`);
      else navigate(`/e/${found.code}/join`);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="opening">
      <div className="opening-top">
        <FlagMark main="#FFFFFF" className="lg" />
      </div>
      <div className="opening-copy">
        <Wordmark main="#FFFFFF" ring="#14201B" className="lg" />
        <p className="tagline">Every score. Every format.</p>
      </div>
      <div className="opening-actions">
        {!joinOpen ? (
          <>
            <button className="btn dark" onClick={() => navigate('/start')}>Start a round</button>
            <button className="btn secondary" onClick={() => navigate('/society/new')}>Create a society</button>
            <button className="btn secondary" onClick={() => setJoinOpen(true)}>Join with a code</button>
            <button className="btn secondary" onClick={openWednesdayFiddle} disabled={busy}>Open The Wednesday Fiddle</button>
            <button className="btn secondary" onClick={openDemoSeason} disabled={busy}>View 2026 season standings</button>
            <button className="btn secondary" onClick={startDemo} disabled={busy}>Try the demo trip</button>
          </>
        ) : (
          <>
            <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="PAR-482" />
            <button
              className="btn dark"
              disabled={!code}
              onClick={joinCode}
            >
              Join
            </button>
            <button className="btn secondary" onClick={() => setJoinOpen(false)}>Back</button>
          </>
        )}
        {error && <p>{error}</p>}
      </div>
    </div>
  );
}

function StartRoundPage() {
  const navigate = useNavigate();
  const { update } = useSession();
  const [step, setStep] = useState('format');
  const [formatId, setFormatId] = useState('shambles');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [courses, setCourses] = useState([]);
  const [create, setCreate] = useState({ name: '', kind: 'day', pin: '', courseId: 'belfry-brabazon', teeId: 'yellow' });
  const [formatText, setFormatText] = useState(FORMAT_CARDS.find((f) => f.id === 'shambles')?.text || '');
  const [preview, setPreview] = useState(null);
  const [allowance, setAllowance] = useState(85);
  const [minDrives, setMinDrives] = useState(3);
  const [scrambleUseTeamSplit, setScrambleUseTeamSplit] = useState(true);
  const chosen = FORMAT_CARDS.find((f) => f.id === formatId) || FORMAT_CARDS[0];

  useEffect(() => {
    api.courses().then((d) => {
      setCourses(d.courses);
      const course = d.courses.find((item) => item.id === 'belfry-brabazon') || d.courses[0];
      if (course) {
        setCreate((current) => ({
          ...current,
          courseId: current.courseId || course.id,
          teeId: current.teeId && (course.tees || []).some((tee) => tee.id === current.teeId)
            ? current.teeId
            : defaultTeeId(course),
        }));
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setFormatText(chosen.text);
  }, [chosen.text]);

  useEffect(() => {
    if (!formatText) return undefined;
    const t = setTimeout(() => {
      api.parseFormat(formatText).then((d) => {
        setPreview(d.format);
        setAllowance(d.format.allowancePercent);
        setMinDrives(d.format.minDrives ?? 0);
        setScrambleUseTeamSplit(d.format.scrambleUseTeamSplit !== false);
      }).catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [formatText]);

  const applyCreateRules = async (next) => {
    const family = preview?.family || (formatId.includes('scramble') ? 'scramble' : formatId.includes('shambles') ? 'shambles' : preview?.family);
    const synced = syncFormatText(formatText || chosen.text, {
      allowance: next.allowance ?? allowance,
      minDrives: next.minDrives ?? minDrives,
      scrambleUseTeamSplit: next.scrambleUseTeamSplit ?? scrambleUseTeamSplit,
      family,
    });
    setFormatText(synced);
    if (next.allowance != null) setAllowance(next.allowance);
    if (next.minDrives != null) setMinDrives(next.minDrives);
    if (next.scrambleUseTeamSplit != null) setScrambleUseTeamSplit(next.scrambleUseTeamSplit);
    const parsed = await api.parseFormat(synced, {
      handicapAllowance: next.scrambleUseTeamSplit === true ? undefined : (next.allowance ?? allowance),
      minDrivesPerPlayer: next.minDrives ?? minDrives,
      scrambleUseTeamSplit: next.scrambleUseTeamSplit ?? scrambleUseTeamSplit,
    });
    setPreview(parsed.format);
  };

  const createEvent = async () => {
    setBusy(true);
    try {
      const created = await api.createEvent({
        name: create.name || (create.kind === 'trip' ? 'Golf trip' : 'Society day'),
        kind: create.kind,
        pin: create.pin || undefined,
        courseId: create.courseId,
        teeId: create.teeId || defaultTeeId(courses.find((course) => course.id === create.courseId)),
        formatText,
        handicapAllowance: preview?.family === 'scramble' && scrambleUseTeamSplit ? 100 : allowance,
        minDrivesPerPlayer: needsDriveControl(preview) ? minDrives : (preview?.minDrives ?? 0),
        scrambleUseTeamSplit: preview?.family === 'scramble' ? scrambleUseTeamSplit : false,
        rounds: create.kind === 'trip' ? 2 : 1,
      });
      update({
        code: created.code,
        organiserToken: created.organiserToken,
        demoPin: created.pin,
        groupId: null,
        playerId: null,
        roundId: created.roundId || null,
      });
      navigate(`/e/${created.code}/organiser`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (step === 'format') {
    return (
      <div className="light-screen">
        <Link to="/" className="muted" style={{ textDecoration: 'none', minHeight: 48, display: 'inline-flex', alignItems: 'center' }}>Back</Link>
        <h1 className="screen-title">Pick your format</h1>
        {FORMAT_CARDS.map((format) => (
          <OptionCard
            key={format.id}
            selected={formatId === format.id}
            title={format.name}
            desc={format.desc}
            onClick={() => setFormatId(format.id)}
          />
        ))}
        <div className="sticky-bottom">
          <button className="btn" onClick={() => setStep('details')}>Continue</button>
        </div>
      </div>
    );
  }

  return (
    <div className="light-screen">
      <button className="btn ghost" onClick={() => setStep('format')}>Back to formats</button>
      <h1 className="screen-title">Set up the round</h1>
      <div className="card stack">
        <label className="field">Event name
          <input value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} placeholder="Thursday society" />
        </label>
        <OptionCard selected={create.kind === 'day'} title="Society day" desc="One round." onClick={() => setCreate({ ...create, kind: 'day' })} />
        <OptionCard selected={create.kind === 'trip'} title="Golf trip" desc="More than one round." onClick={() => setCreate({ ...create, kind: 'trip' })} />
        <CoursePicker
          courses={courses}
          value={create.courseId}
          onChange={(courseId) => {
            const course = courses.find((item) => item.id === courseId);
            setCreate({ ...create, courseId, teeId: defaultTeeId(course) });
          }}
        />
        <TeePicker
          tees={courses.find((course) => course.id === create.courseId)?.tees || []}
          value={create.teeId || defaultTeeId(courses.find((course) => course.id === create.courseId))}
          onChange={(teeId) => setCreate({ ...create, teeId })}
        />
        <label className="field">Organiser PIN
          <input value={create.pin} onChange={(e) => setCreate({ ...create, pin: e.target.value })} placeholder="Optional 4 digits" />
        </label>
      </div>
      <div className="card stack">
        <h3>Round rules</h3>
        <FormatRuleControls
          format={preview || { family: formatId.includes('scramble') ? 'scramble' : formatId.includes('shambles') ? 'shambles' : 'stableford' }}
          allowance={allowance}
          minDrives={minDrives}
          scrambleUseTeamSplit={scrambleUseTeamSplit}
          onAllowance={(value) => applyCreateRules({ allowance: value, scrambleUseTeamSplit: preview?.family === 'scramble' ? false : scrambleUseTeamSplit })}
          onMinDrives={(value) => applyCreateRules({ minDrives: value })}
          onScrambleMode={(useSplit) => applyCreateRules({ scrambleUseTeamSplit: useSplit, allowance: useSplit ? 100 : allowance })}
        />
        {preview && (
          <div className="stack preview">
            <h3>How this round will score</h3>
            <ul>
              {preview.preview.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </div>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn" disabled={busy || !preview} onClick={createEvent}>Create the round</button>
    </div>
  );
}

function JoinPage() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { session, update } = useSession();
  const [data, setData] = useState(null);
  const [playerId, setPlayerId] = useState(session?.playerId || '');
  const [groupId, setGroupId] = useState(session?.groupId || '');
  const [error, setError] = useState('');

  useEffect(() => {
    api.event(code).then(setData).catch((err) => setError(err.message));
  }, [code]);

  if (error) return <div className="light-screen"><p className="error">{error}</p><Link to="/">Back</Link></div>;
  if (!data) return <div className="light-screen"><p>Loading {code}</p></div>;

  const confirm = () => {
    update({
      code: code.toUpperCase(),
      playerId,
      groupId,
      roundId: data.round.id,
      societyCode: data.event.societyCode || session?.societyCode,
    });
    navigate(`/e/${code}/scorecard`);
  };

  return (
    <div className="light-screen">
      <Wordmark />
      <h1 className="screen-title">Join the round</h1>
      <p className="muted">{data.event.name} · {data.event.code}</p>
      <p className="muted">{data.round.status === 'setup' ? 'Setup · fourballs allocated, scoring starts when the Organiser tees off.' : 'Live · open your fourball and enter scores.'}</p>
      <h2 style={{ fontSize: 20, margin: '8px 0 0' }}>Fourballs ready to score</h2>
      {data.groups.map((g) => (
        <button
          type="button"
          key={g.id}
          className={`option ${groupId === g.id ? 'selected' : ''}`}
          onClick={() => setGroupId(g.id)}
        >
          <span className="radio" />
          <span>
            <strong>{g.name}</strong>
            <span className="desc">
              {g.playerIds.map((id) => {
                const player = data.players.find((item) => item.id === id);
                return player ? `${player.name}${player.isGhost ? ' (Ghost)' : ''} · ${playingHandicapLabel(player)}` : null;
              }).filter(Boolean).join(' · ') || 'Waiting for players'}
            </span>
          </span>
        </button>
      ))}
      {!data.groups.length && <p className="muted">The Organiser is still allocating fourballs.</p>}
      <h2 style={{ fontSize: 20, margin: '8px 0 0' }}>Who are you</h2>
      {data.players.filter((p) => !p.isGhost && data.groups.some((group) => group.playerIds.includes(p.id))).map((p) => (
        <OptionCard
          key={p.id}
          selected={playerId === p.id}
          title={p.name}
          desc={`Handicap index ${formatHandicapIndex(p.handicapIndex)} · ${playingHandicapLabel(p)}`}
          onClick={() => {
            setPlayerId(p.id);
            const assigned = data.groups.find((group) => group.playerIds.includes(p.id));
            if (assigned) setGroupId(assigned.id);
          }}
        />
      ))}
      <button className="btn" disabled={!playerId || !groupId} onClick={confirm}>
        {data.round.status === 'setup' ? 'Open your fourball' : 'Go to the first tee'}
      </button>
      <button className="btn ghost" onClick={() => { update({ code: code.toUpperCase() }); navigate(`/e/${code}/organiser`); }}>
        I am the Organiser
      </button>
    </div>
  );
}

function Shell({ children, wide, dark, hideTop }) {
  const { code } = useParams();
  const location = useLocation();
  const session = loadSession();
  const items = [
    ['scorecard', 'Scorecard', 'Scorecard', IconScorecard],
    ['leaderboard', 'Board', 'Leaderboard', IconLeaderboard],
    ['groups', 'Groups', 'Groups', IconGroups],
    ['handicaps', 'Handicap', 'Handicaps', IconHandicaps],
    ['organiser', 'Organiser', 'Organiser', IconOrganiser],
  ];
  if (session?.societyCode) {
    items.splice(2, 0, ['season', 'Season', 'Season standings', IconLeaderboard]);
  }
  return (
    <div className={`app-shell ${wide ? 'wide' : ''} ${dark ? 'dark' : ''}`}>
      {!hideTop && (
        <header className="topbar">
          <Wordmark main="#FFFFFF" ring="#FF7A52" />
          <Link to="/">Home</Link>
        </header>
      )}
      {children}
      <nav className={`bottom-nav ${items.length > 5 ? 'six-nav' : ''}`}>
        {items.map(([path, label, aria, Icon]) => (
          <Link
            key={path}
            to={path === 'season' && session?.societyCode ? `/s/${session.societyCode}/season` : `/e/${code}/${path}`}
            aria-label={aria}
            className={location.pathname.endsWith(path) ? 'active' : ''}
          >
            <Icon />
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function RoundSwitcher({ data, update, dark }) {
  if (!data || data.rounds.length < 2) return null;
  return (
    <div className="round-switch">
      {data.rounds.map((round) => (
        <button
          key={round.id}
          className={`chip ${data.round.id === round.id ? 'active' : ''}`}
          onClick={() => update({ roundId: round.id })}
        >
          {round.roundNumber ? `Round ${round.roundNumber}` : round.name}
        </button>
      ))}
    </div>
  );
}

function ScorecardPage() {
  const { code } = useParams();
  const { session, update } = useSession();
  const eventSession = sessionForRoute(session, code);
  const { data, error, setData } = useEvent(eventSession);
  const [hole, setHole] = useState(1);
  const [pairMessage, setPairMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [drafts, setDrafts] = useState({});
  const draftsRef = useRef({});
  const saveQueue = useRef(Promise.resolve());
  const dataRef = useRef(data);
  dataRef.current = data;
  const group = resolveScorecardGroup(data, eventSession);
  const teeHole = resolveTeeHole(data, hole);
  const format = data?.round?.format;
  const loadState = scorecardLoadState({ data, error, session: eventSession, group, teeHole });

  const scoresForHole = useMemo(() => {
    const map = {};
    asArray(data?.scores).forEach((s) => {
      if (Number(s.hole) === Number(hole)) map[s.playerId] = s;
    });
    return map;
  }, [data, hole]);

  const teamHole = asArray(data?.teamHoles).find((t) => t.groupId === group?.id && Number(t.hole) === Number(hole));
  const drivePlayerId = format?.family === 'scramble'
    ? teamHole?.drivePlayerId
    : asArray(group?.playerIds).find((id) => scoresForHole[id]?.driveUsed);

  if (loadState === 'join') return <Navigate to={`/e/${code}/join`} />;
  if (loadState === 'error') return <Shell hideTop><div className="page"><p className="error">{error || 'The Scorecard could not be loaded.'}</p></div></Shell>;
  if (loadState === 'loading') return <Shell hideTop><div className="page"><p>Loading scorecard</p></div></Shell>;
  if (loadState === 'no-groups') {
    return (
      <Shell hideTop>
        <div className="page stack">
          <p>The Organiser is still allocating fourballs.</p>
          <Link to={`/e/${code}/join`} className="btn" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Open join</Link>
        </div>
      </Shell>
    );
  }
  if (loadState === 'no-tee') {
    return (
      <Shell hideTop>
        <div className="page stack">
          <p className="error">This round has no course card yet, so the Scorecard cannot show hole pars.</p>
          <Link to={`/e/${code}/join`} className="btn" style={{ textDecoration: 'none', display: 'grid', placeItems: 'center' }}>Back to join</Link>
        </div>
      </Shell>
    );
  }

  const players = scorecardPlayers(group, data.players);
  const groupScore = asArray(group?.holes).length
    ? group
    : (asArray(data.leaderboard?.groups).find((g) => g.groupId === group.id)
      || asArray(data.leaderboard?.groups).find((g) => String(g.groupId).startsWith(group.id)));
  const holeResult = data.round.status === 'setup'
    ? null
    : asArray(groupScore?.holes).find((h) => Number(h.hole) === Number(hole));
  const holeDraft = drafts[hole] || {};

  const currentGrossMap = () => {
    const map = {};
    const latest = dataRef.current;
    const latestScores = {};
    asArray(latest?.scores).forEach((row) => {
      if (Number(row.hole) === Number(hole)) latestScores[row.playerId] = row;
    });
    const latestGroup = resolveScorecardGroup(latest, eventSession) || group;
    const latestHole = asArray(latestGroup?.holes).find((row) => Number(row.hole) === Number(hole));
    players.forEach((player) => {
      map[player.id] = displayedGross(player.id, {
        draft: draftsRef.current[hole],
        serverScore: latestScores[player.id],
        holeResult: latestHole || holeResult,
      });
    });
    return map;
  };

  const save = (nextScores, nextDrive = drivePlayerId, teamGross = teamHole?.gross) => {
    if (data.round.status === 'setup') return Promise.resolve();
    const run = async () => {
      try {
        const payload = await api.saveScores(code, {
          roundId: data.round.id,
          groupId: group.id,
          hole,
          drivePlayerId: nextDrive,
          teamGross,
          scores: nextScores,
        });
        setData(payload);
        setSaveError('');
        setDrafts((current) => {
          const holeDraft = { ...(current[hole] || {}) };
          asArray(payload.scores).forEach((row) => {
            if (Number(row.hole) === Number(hole) && holeDraft[row.playerId] === row.gross) {
              delete holeDraft[row.playerId];
            }
          });
          const next = { ...current };
          if (Object.keys(holeDraft).length) next[hole] = holeDraft;
          else delete next[hole];
          draftsRef.current = next;
          return next;
        });
      } catch (err) {
        setSaveError(err.message || 'The score could not be saved.');
      }
    };
    saveQueue.current = saveQueue.current.then(run, run);
    return saveQueue.current;
  };

  const setGross = (playerId, gross) => {
    const nextValue = Math.max(1, Math.min(15, gross));
    const nextDraft = { ...(draftsRef.current[hole] || {}), [playerId]: nextValue };
    const nextDrafts = { ...draftsRef.current, [hole]: nextDraft };
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
    const grossByPlayer = { ...currentGrossMap(), [playerId]: nextValue };
    save(holeScorePayload(players, grossByPlayer, drivePlayerId));
  };

  const playerHoleFor = (player) => {
    const holes = player?.holes?.length ? player.holes : data?.tee?.holes;
    return (holes || []).find((item) => Number(item.number) === Number(hole)) || teeHole;
  };

  const bump = (playerId, delta, current) => {
    const player = players.find((item) => item.id === playerId);
    setGross(playerId, nextGrossValue(current, delta, playerHoleFor(player).par));
  };

  const cue = formatCue(format, hole, teeHole, group, data.players, holeResult);

  return (
    <Shell hideTop>
      <header className="score-header">
        <div className="spread">
          <Wordmark main="#FFFFFF" ring="#FF7A52" />
          <Link to="/" style={{ color: '#B9C9BD', textDecoration: 'none', fontWeight: 600 }}>Home</Link>
        </div>
        <div className="format-line" style={{ marginTop: 12 }}>{cue}</div>
        <div className="format-line">{data.courseTeeBanner || formatCourseTeeBanner(data.course, data.tee)}</div>
        <div className="hole-line">
          <button className="hole-step" onClick={() => setHole((current) => clampHole(current - 1))} aria-label="Previous hole" disabled={hole <= 1}>‹</button>
          <div style={{ textAlign: 'center' }}>
            <h1>Hole {hole}</h1>
            <div className="format-line">Par {teeHole.par} · Stroke index {teeHole.strokeIndex}</div>
          </div>
          <button className="hole-step" onClick={() => setHole((current) => clampHole(current + 1))} aria-label="Next hole" disabled={hole >= 18}>›</button>
        </div>
      </header>
      <div className="page stack">
        <RoundSwitcher data={data} update={update} />
        {data.round.status === 'setup' && (
          <div className="banner">This round is still in setup. Your fourball is allocated. Scoring opens when the Organiser starts the round.</div>
        )}
        {(group.canSelectPairs || (group.playerIds || []).length >= 3) && (
          <div className="card stack">
            <PairPicker
              code={code}
              data={data}
              group={group}
              setData={setData}
              setMessage={setPairMessage}
              hole={hole}
            />
            {pairMessage && <p className="muted">{pairMessage}</p>}
          </div>
        )}
        {data.event.blackoutAfterHole && hole > data.event.blackoutAfterHole && !data.event.revealed && (
          <div className="banner">Holes after {data.event.blackoutAfterHole} stay on your card. The live board stays locked until the Organiser reveals.</div>
        )}
        {saveError && <p className="error">{saveError}</p>}

        {format.requiresDrive && data.round.status !== 'setup' && (
          <div className="card stack">
            <strong>Whose drive was used</strong>
            <div className="drive-row">
              {players.filter((p) => !p.isGhost).map((p) => (
                <button
                  key={p.id}
                  className={`drive-btn ${drivePlayerId === p.id ? 'active' : ''}`}
                  onClick={() => {
                    if (format.family === 'scramble') save([], p.id, teamHole?.gross ?? null);
                    else {
                      save(holeScorePayload(players, currentGrossMap(), p.id), p.id);
                    }
                  }}
                >
                  {p.name.split(' ')[0]}
                </button>
              ))}
            </div>
            {format.minDrives ? (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {(group.driveTracker || []).map((d) => (
                  <span key={d.playerId} className={`badge ${d.met ? 'ok' : ''}`}>{d.name?.split(' ')[0]} {d.label}</span>
                ))}
              </div>
            ) : (
              <p className="muted">No minimum drives this round.</p>
            )}
          </div>
        )}

        {data.round.status === 'setup' ? (
          players.map((player) => (
            <div key={player.id} className="player-card">
              <div className="spread">
                <h3>{player.name}{player.isGhost ? ' · Ghost' : ''}</h3>
                <span>{playingHandicapLabel(player)}</span>
              </div>
              <p className="muted">Course handicap {player.courseHandicap}. Scores open when the Organiser starts the round.</p>
              {player.teeOverride && <span className="badge">{playerTeeBadge(player)}</span>}
            </div>
          ))
        ) : format.family === 'scramble' ? (
          <div className="player-card">
            <div className="spread">
              <h3>{group.name} team score</h3>
              <span>Team handicap {group.teamPlayingHandicap}</span>
            </div>
            <div className="score-controls">
              <button className="pm-btn" onClick={() => save([], drivePlayerId, Math.max(1, (teamHole?.gross || teeHole.par) - 1))} aria-label="Lower team score"><IconMinus /></button>
              <ScoreSymbol score={teamHole?.gross} par={teeHole.par} />
              <button className="pm-btn" onClick={() => save([], drivePlayerId, teamHole?.gross == null ? teeHole.par : Math.min(15, teamHole.gross + 1))} aria-label="Raise team score"><IconPlus /></button>
            </div>
          </div>
        ) : (() => {
          const pairOrder = (group.sideCompFormat && group.sideCompFormat !== 'off' || data.round.pairFormat)
            ? [...(group.pair1 || []), ...(group.pair2 || []), ...players.map((p) => p.id).filter((id) => !(group.pair1 || []).includes(id) && !(group.pair2 || []).includes(id))]
            : players.map((p) => p.id);
          const orderedPlayers = pairOrder.map((id) => players.find((p) => p.id === id)).filter(Boolean);
          const showPairHeadings = Boolean((group.sideCompFormat && group.sideCompFormat !== 'off') || data.round.pairFormat);
          const pair1Ids = group.pair1 || [];
          const pair2Ids = group.pair2 || [];
          return orderedPlayers.map((player) => {
            const shots = player.shots?.find((s) => s.hole === hole)?.shots || 0;
            const selected = displayedGross(player.id, {
              draft: holeDraft,
              serverScore: scoresForHole[player.id],
              holeResult,
            });
            const points = holeResult?.players?.find((p) => p.playerId === player.id)?.points;
            const counting = holeResult?.countingPlayerIds?.includes(player.id);
            const pairHeading = showPairHeadings && pair1Ids[0] === player.id
              ? 'Pair 1'
              : showPairHeadings && pair2Ids[0] === player.id
                ? 'Pair 2'
                : null;
            return (
              <div key={player.id} className="stack">
                {pairHeading && <p className="pair-heading">{pairHeading}</p>}
                <div className={`player-card ${counting ? 'counting' : ''}`}>
                  <div className="spread">
                    <h3>{player.name}{player.isGhost ? ' · Ghost' : ''}</h3>
                    <span>{playingHandicapLabel(player)}</span>
                  </div>
                  {player.teeOverride && <span className="badge">{playerTeeBadge(player)}</span>}
                  {player.teeOverride && (
                    <p className="muted">Par {playerHoleFor(player).par} · Stroke index {playerHoleFor(player).strokeIndex}</p>
                  )}
                  <div className="row">
                    <ShotDots shots={shots} />
                    {points != null && <span className="badge">{points} pts</span>}
                    {counting && <span className="badge ok">Counts this hole</span>}
                    {format.family === 'yellow_ball' && holeResult?.yellowBallPlayerId === player.id && <span className="badge">Yellow ball</span>}
                  </div>
                  {!player.isGhost ? (
                    <div className="score-controls">
                      <button className="pm-btn" onClick={() => bump(player.id, -1, selected)} aria-label={`Lower ${player.name} score`}><IconMinus /></button>
                      <ScoreSymbol score={selected} par={playerHoleFor(player).par} />
                      <button className="pm-btn" onClick={() => bump(player.id, 1, selected)} aria-label={`Raise ${player.name} score`}><IconPlus /></button>
                    </div>
                  ) : (
                    <div className="score-controls">
                      <span />
                      <ScoreSymbol score={selected} par={playerHoleFor(player).par} />
                      <span />
                    </div>
                  )}
                </div>
              </div>
            );
          });
        })()}

        {format.family === 'vegas' && holeResult?.pair1 && (
          <div className="card">
            <strong>Vegas this hole</strong>
            <p>Pair 1: {holeResult.pair1.raw}{holeResult.pair1.flipped ? ` becomes ${holeResult.pair1.number}` : ` = ${holeResult.pair1.number}`}</p>
            {holeResult.pair2 && (
              <p>Pair 2: {holeResult.pair2.raw}{holeResult.pair2.flipped ? ` becomes ${holeResult.pair2.number} after the flip` : ` = ${holeResult.pair2.number}`}</p>
            )}
          </div>
        )}

        {format.family === 'pairs_betterball' && holeResult?.pair1 && (
          <div className="card stack">
            <strong>Pairs this hole</strong>
            {[holeResult.pair1, holeResult.pair2].filter(Boolean).map((pair, index) => {
              const counted = (pair.countingPlayerIds || [])
                .map((id) => data.players.find((p) => p.id === id)?.name)
                .filter(Boolean);
              const label = pair.playerIds
                .map((id) => data.players.find((p) => p.id === id)?.name)
                .filter(Boolean)
                .join(' and ') || `Pair ${index + 1}`;
              return (
                <p key={pair.playerIds.join('-')}>
                  {label}: {pair.holeScore == null ? 'Waiting for both scores' : `${pair.holeScore} pts`}
                  {counted.length ? ` · ${counted.join(' and ')} counted` : ''}
                  {pair.tied ? ' · scores tied' : ''}
                </p>
              );
            })}
          </div>
        )}

        {format.family === 'best_two' && holeResult && (
          <div className="card">
            <strong>Fourball this hole</strong>
            <p>
              {holeResult.holeScore == null ? 'Waiting for the fourball scores' : `${holeResult.holeScore} pts`}
              {holeResult.countingPlayerIds?.length
                ? ` · ${(holeResult.countingPlayerIds || []).map((id) => data.players.find((p) => p.id === id)?.name).filter(Boolean).join(' and ')} counted`
                : ''}
            </p>
          </div>
        )}
      </div>
    </Shell>
  );
}

function ShotDots({ shots }) {
  if (!shots) return <span className="muted">No shot</span>;
  const n = Math.abs(shots);
  return (
    <div className="row">
      <div className="dots">
        {Array.from({ length: n }, (_, i) => <span key={i} className={`dot ${shots < 0 ? 'plus' : ''}`} />)}
      </div>
      <span className="muted">{shots > 0 ? `${shots} shot${shots > 1 ? 's' : ''}` : `${n} shot${n > 1 ? 's' : ''} given back`}</span>
    </div>
  );
}

function formatCue(format, hole, teeHole, group, players, holeResult) {
  if (!format) return '';
  if (format.family === 'shambles') {
    const best = teeHole.par === 3 && format.par3AllCount ? 4 : format.countBest;
    return `Shambles · best ${best} count${format.minDrives ? ` · ${format.minDrives} drives each` : ''}`;
  }
  if (format.family === 'vegas') return 'Vegas pairs · Pair 1 versus Pair 2';
  if (format.family === 'pairs_betterball') return 'Pairs betterball · Pair 1 and Pair 2';
  if (format.family === 'best_two') {
    const best = teeHole.par === 3 && format.par3AllCount ? 4 : (format.countBest || 2);
    return `Fourball best 2 · best ${best} count`;
  }
  if (format.family === 'scramble') {
    return `Texas Scramble · team handicap ${group.teamPlayingHandicap ?? ''}${format.minDrives ? ` · ${format.minDrives} drives each` : ''}`;
  }
  if (format.family === 'waltz') return `Waltz · best ${format.waltzPattern[(hole - 1) % 3]} count`;
  if (format.family === 'yellow_ball') {
    const yid = holeResult?.yellowBallPlayerId || group.playerIds[(hole - 1) % group.playerIds.length];
    const name = players.find((p) => p.id === yid)?.name || 'Yellow ball';
    return `Yellow ball · ${name}`;
  }
  if (format.family === 'multiplier') return 'Multiplier · best two scores multiplied';
  if (format.family === 'sixes') {
    const label = hole <= 6 ? 'A and B versus C and D' : hole <= 12 ? 'A and C versus B and D' : 'A and D versus B and C';
    return `Sixes · ${label}`;
  }
  if (format.family === 'strokeplay') return 'Strokeplay · lowest net wins';
  return `${format.name} · enter the gross score`;
}

function shortName(name) {
  if (!name) return 'The leader';
  if (name.includes('&')) {
    return name.split('&').map((part) => part.trim().split(' ')[0]).join(' and ');
  }
  return name;
}

function leaderHeadline(board) {
  const leader = board.entries[0];
  const second = board.entries[1];
  if (!leader) return 'No scores yet';
  const who = shortName(leader.name);
  const plural = who.includes(' and ');
  const verb = plural ? 'lead' : 'leads';
  const thru = board.blackoutActive ? ` through ${board.maxHole}` : leader.thru ? ` through ${leader.thru}` : '';
  if (!second) return `${who} ${verb}${thru}`;
  const gap = Math.abs(leader.total - second.total);
  if (gap === 0) return `${who} ${plural ? 'are' : 'is'} tied${thru}`;
  if (!board.lowestWins && gap === 1) return `${who} ${verb} by a point${thru}`;
  const unit = board.lowestWins ? ' on the total' : gap === 1 ? ' point' : ' points';
  return `${who} ${verb} by ${gap}${unit}${thru}`;
}

function LeaderboardPage() {
  const { code } = useParams();
  const { session, update } = useSession();
  const { data, error } = useEvent(session?.code === code ? session : { code });
  const [revealPin, setRevealPin] = useState('');
  const [msg, setMsg] = useState('');
  const [boardView, setBoardView] = useState('round');
  const [season, setSeason] = useState(null);
  const [seasonYear, setSeasonYear] = useState(null);
  const [openSeasonId, setOpenSeasonId] = useState(null);

  useEffect(() => {
    const societyCode = data?.event?.societyCode || session?.societyCode;
    if (!societyCode || boardView !== 'season') return undefined;
    api.season(societyCode, seasonYear).then((payload) => {
      setSeason(payload);
      if (!seasonYear) setSeasonYear(payload.year);
    }).catch(() => {});
    return undefined;
  }, [boardView, data?.event?.societyCode, session?.societyCode, seasonYear]);

  if (!data) return <Shell dark hideTop><div className="page dark"><p>{error || 'Loading leaderboard'}</p></div></Shell>;
  const board = data.leaderboard;

  const handicapFor = (entry) => {
    const player = data.players.find((p) => p.id === entry.id);
    if (player) return player.playingHandicap;
    const group = data.groups.find((g) => g.id === entry.groupId || g.id === entry.id);
    if (group?.teamPlayingHandicap != null) return group.teamPlayingHandicap;
    return null;
  };

  return (
    <Shell dark hideTop>
      <div className="page dark stack">
        <div className="leader-head">
          <Wordmark main="#FFFFFF" ring="#FF7A52" />
          <h1 className="screen-title" style={{ color: '#FFFFFF', marginTop: 16 }}>
            {boardView === 'season' && season ? season.headline : leaderHeadline(board)}
          </h1>
          <p className="muted">
            {boardView === 'season' && season
              ? `${season.society?.name || data.event.societyName || 'Society'} · ${season.scoringRuleLabel || ''}`
              : `${board.blackoutActive ? `Standings through hole ${board.maxHole}` : 'Full 18 holes'}${board.lowestWins ? ' · lowest wins' : ''}`}
          </p>
        </div>
        {(data.event.societyCode || session?.societyCode) && (
          <div className="round-switch">
            <button className={`chip ${boardView === 'round' ? 'active' : ''}`} onClick={() => setBoardView('round')}>This round</button>
            <button className={`chip ${boardView === 'season' ? 'active' : ''}`} onClick={() => setBoardView('season')}>Season standings</button>
          </div>
        )}
        {boardView === 'season' && (
          <p className="muted">{season?.pointsLegend || '1st +7 · 2nd +5 · 3rd +3 · Field +1 · Last −2'}</p>
        )}
        {boardView === 'round' && <RoundSwitcher data={data} update={update} dark />}
        {boardView === 'season' && season && (
          <>
            <div className="round-switch">
              {(season.years || [season.year]).map((item) => (
                <button key={item} className={`chip ${Number(seasonYear || season.year) === item ? 'active' : ''}`} onClick={() => setSeasonYear(item)}>
                  {item}
                </button>
              ))}
            </div>
            <div>
              {season.entries.map((entry) => (
                <div key={entry.id}>
                  <button type="button" className="leader-row season-row" onClick={() => setOpenSeasonId(openSeasonId === entry.id ? null : entry.id)}>
                    <div className="pos">{entry.position}</div>
                    <div>
                      <strong>{entry.name}</strong>
                      <div className="muted">
                        Qualifiers {entry.qualifiersLabel || entry.roundsPlayed}
                        {` · Gross ${entry.grossPoints ?? entry.seasonPoints}`}
                        {` · Penalties ${entry.penalties ?? 0}`}
                      </div>
                    </div>
                    <div className={`leader-score ${entry.position === 1 ? 'lead' : ''}`}>{entry.seasonPoints}</div>
                  </button>
                  {openSeasonId === entry.id && (
                    <div className="season-history">
                      {entry.history.map((row) => (
                        <Link key={row.roundId} to={`/e/${row.eventCode}/leaderboard`} className="history-row">
                          <div className="history-main">
                            <strong>{row.playedOnLabel}</strong>
                            <div className="muted">{row.courseName} · {row.formatName}</div>
                          </div>
                          <div className="history-score">
                            <span>{row.placeLabel || `Pos ${row.position}`} · {row.seasonPointsText || `${row.seasonPointsLabel || row.seasonPoints} pts`}</span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
        {boardView === 'round' && board.blackoutActive && (
          <div className="banner">Closing holes are locked. The board uses holes 1 to {board.maxHole} only.</div>
        )}
        {boardView === 'round' && data.event.revealed && <div className="banner">Final leaderboard revealed. Full cards are open.</div>}
        {boardView === 'round' && <div>
          {board.entries.map((entry) => (
            <div className="leader-row" key={entry.id}>
              <div className="pos">{entry.position}</div>
              <div>
                <strong>{entry.name}</strong>
                <div className="muted">
                  {handicapFor(entry) != null ? `Handicap ${handicapFor(entry)} · ` : ''}
                  Thru {entry.thru}
                  {entry.locked && <> · <span className="badge lock"><IconLock /> 16–18 locked</span></>}
                </div>
              </div>
              <div className={`leader-score ${entry.position === 1 ? 'lead' : ''}`}>{entry.total}</div>
            </div>
          ))}
          {!board.entries.length && <p className="muted">No scores yet.</p>}
        </div>}
        {boardView === 'round' && data.tripStandings && (
          <div>
            <h2 className="screen-title" style={{ fontSize: 28, color: '#fff' }}>Trip standing</h2>
            {data.tripStandings.map((round) => (
              <div key={round.roundId} style={{ marginBottom: 18 }}>
                <p className="muted">{round.name}{round.lowestWins ? ' · lowest wins' : ''}</p>
                {round.entries.map((row) => (
                  <div className="leader-row" key={`${round.roundId}-${row.id}`}>
                    <div className="pos">{row.position}</div>
                    <div>{row.name}</div>
                    <div className={`leader-score ${row.position === 1 ? 'lead' : ''}`}>{row.total}</div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {boardView === 'round' && board.blackoutActive && session?.organiserToken && (
          <div className="stack">
            <h3>Reveal the final board</h3>
            <input value={revealPin} onChange={(e) => setRevealPin(e.target.value)} placeholder="Organiser PIN" />
            <button className="btn" onClick={async () => {
              try {
                await api.reveal(code, revealPin);
                setMsg('Leaderboard revealed.');
              } catch (err) {
                setMsg(err.message);
              }
            }}>Reveal the final board</button>
            {msg && <p>{msg}</p>}
          </div>
        )}
      </div>
    </Shell>
  );
}

function GroupsPage() {
  const { code } = useParams();
  const { session, update } = useSession();
  const { data, setData } = useEvent(session?.code === code ? session : { code });
  const [pairMessage, setPairMessage] = useState('');
  if (!data) return <Shell><div className="page"><p>Loading groups</p></div></Shell>;
  return (
    <Shell>
      <div className="page stack">
        <h1 className="screen-title">Groups</h1>
        <RoundSwitcher data={data} update={update} />
        {pairMessage && <p className="muted">{pairMessage}</p>}
        {data.groups.map((group) => (
          <div className="card stack" key={group.id}>
            <div className="spread">
              <h3>{group.name}</h3>
              <span className={`badge ${group.locked ? 'lock' : ''}`}>
                {group.locked && <IconLock />}
                {group.statusLabel || `Thru ${group.thru || 0}`}
              </span>
            </div>
            <PairPicker
              code={code}
              data={data}
              group={group}
              setData={setData}
              setMessage={setPairMessage}
            />
            <ul>
              {(group.slots || group.playerIds.map((id, slot) => ({ slot, playerId: id }))).map((slot) => {
                const id = slot.playerId;
                if (!id) return null;
                const p = data.players.find((pl) => pl.id === id);
                const pairLabel = slot.pair ? `Pair ${slot.pair} · ` : '';
                return <li key={id}>{pairLabel}{p?.name}{p?.isGhost ? ' · Ghost' : ''} · Course {p?.courseHandicap} · {playingHandicapLabel(p)}</li>;
              })}
            </ul>
            {!!group.driveTracker?.length && data.round.format.requiresDrive && data.round.format.minDrives ? (
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {group.driveTracker.map((d) => <span key={d.playerId} className={`badge ${d.met ? 'ok' : ''}`}>{d.name?.split(' ')[0]} {d.label}</span>)}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </Shell>
  );
}

function HandicapsPage() {
  const { code } = useParams();
  const { session, update } = useSession();
  const { data, setData } = useEvent(session?.code === code ? session : { code });
  const [message, setMessage] = useState('');
  if (!data) return <Shell><div className="page"><p>Loading handicaps</p></div></Shell>;
  return (
    <Shell>
      <div className="page stack">
        <h1 className="screen-title">Handicaps</h1>
        <RoundSwitcher data={data} update={update} />
        <div className="course-tee-banner">
          {data.courseTeeBanner || formatCourseTeeBanner(data.course, data.tee)}
          <p className="muted">
            Course Handicap = round(Handicap Index × (Slope / 113) + (Course Rating − Par)).
            Playing Handicap = round(Course Handicap × allowance %).
          </p>
        </div>
        <TeePicker
          tees={data.course?.tees || []}
          value={data.round.teeId}
          label="Round tee"
          onChange={async (teeId) => {
            setData(await api.updateRoundTee(code, data.round.id, { teeId, groupId: session?.groupId || null }));
            setMessage('Round tee updated. Course and Playing Handicaps recalculated. Hole scores are unchanged.');
          }}
        />
        <p className="muted">
          Course handicap uses the index, slope and course rating.
          {data.round.format.family === 'scramble' && data.round.format.scrambleUseTeamSplit !== false
            ? ' Scramble team handicaps use the WHS split from lowest to highest Course Handicap.'
            : ` Playing handicap uses the ${data.round.format.allowancePercent}% allowance.`}
        </p>
        <p className="muted">Tap Edit to amend a Handicap Index, pick a player tee, or set a manual Playing Handicap for this round. Existing hole scores stay as they are.</p>
        {data.players.map((player) => (
          <HandicapEditor
            key={player.id}
            player={player}
            roundId={data.round.id}
            code={code}
            api={api}
            setData={setData}
            setMessage={setMessage}
            courseTees={data.course?.tees || []}
            roundTee={data.tee}
          />
        ))}
        {message && <p className="success">{message}</p>}
        {data.round.format.family === 'scramble' && (
          <div className="card">
            <h3>Scramble team handicaps</h3>
            <p className="muted">
              {data.round.format.scrambleUseTeamSplit === false
                ? `Flat ${data.round.format.allowancePercent}% allowance. Team handicap is the average Playing Handicap.`
                : `WHS split ${ (data.round.format.scrambleAllowances || []).join('% / ') }% from lowest to highest Course Handicap.`}
            </p>
            {data.groups.map((g) => <p key={g.id}>{g.name}: {g.teamPlayingHandicap}</p>)}
          </div>
        )}
      </div>
    </Shell>
  );
}

function OrganiserPage() {
  const { code } = useParams();
  const { session, update } = useSession();
  const { data, refresh, setData } = useEvent(sessionForRoute(session, code) || { code });
  const [pin, setPin] = useState('');
  const [text, setText] = useState('');
  const [preview, setPreview] = useState(null);
  const [allowance, setAllowance] = useState(95);
  const [minDrives, setMinDrives] = useState(0);
  const [scrambleUseTeamSplit, setScrambleUseTeamSplit] = useState(true);
  const [quick, setQuick] = useState([]);
  const [courses, setCourses] = useState([]);
  const [playerForm, setPlayerForm] = useState({ name: '', handicapIndex: 18, isGhost: false, ghostRule: 'net_par' });
  const [message, setMessage] = useState('');
  const unlocked = Boolean(session?.organiserToken);

  const applyPreview = (format) => {
    setPreview(format);
    setAllowance(format.allowancePercent);
    setMinDrives(format.minDrives ?? 0);
    setScrambleUseTeamSplit(format.family === 'scramble' ? format.scrambleUseTeamSplit !== false : true);
  };

  useEffect(() => {
    api.quickFormats().then((d) => setQuick(d.formats)).catch(() => {});
    api.courses().then((d) => setCourses(d.courses)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!data?.round) return;
    setText(data.round.formatText || '');
    if (data.round.format) applyPreview(data.round.format);
  }, [data?.round?.id]);

  useEffect(() => {
    if (!text) return undefined;
    const t = setTimeout(() => {
      api.parseFormat(text).then((d) => applyPreview(d.format)).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [text]);

  const applyOrganiserRules = async (next) => {
    const family = preview?.family;
    const nextAllowance = next.allowance ?? allowance;
    const nextDrives = next.minDrives ?? minDrives;
    const nextSplit = next.scrambleUseTeamSplit ?? scrambleUseTeamSplit;
    const synced = syncFormatText(text, {
      allowance: nextAllowance,
      minDrives: nextDrives,
      scrambleUseTeamSplit: nextSplit,
      family,
    });
    setText(synced);
    setAllowance(nextAllowance);
    setMinDrives(nextDrives);
    setScrambleUseTeamSplit(nextSplit);
    const parsed = await api.parseFormat(synced, {
      handicapAllowance: family === 'scramble' && nextSplit ? undefined : nextAllowance,
      minDrivesPerPlayer: needsDriveControl(preview) ? nextDrives : undefined,
      scrambleUseTeamSplit: family === 'scramble' ? nextSplit : undefined,
    });
    applyPreview(parsed.format);
  };

  const unlock = async () => {
    try {
      const res = await api.unlockOrganiser(code, pin);
      update({ code, organiserToken: res.organiserToken });
      setMessage('Organiser tools unlocked.');
      refresh();
    } catch (err) {
      setMessage(err.message);
    }
  };

  if (!data) return <Shell wide><div className="page"><p>Loading Organiser</p></div></Shell>;

  return (
    <Shell wide>
      <div className="page stack">
        <h1 className="screen-title">Organiser</h1>
        <p className="muted">Join code {data.event.code} · {data.event.name}</p>
        <p className="muted">{data.round.status === 'setup' ? 'Setup · prepare the format and fourballs before the first tee.' : 'Live · amend fourballs if someone drops out.'}</p>
        {!unlocked && (
          <div className="card stack">
            <h3>Enter the Organiser PIN</h3>
            {session?.demoPin && <p className="muted">Demo PIN {session.demoPin}</p>}
            <input value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN" />
            <button className="btn" onClick={unlock}>Unlock</button>
            {message && <p>{message}</p>}
          </div>
        )}

        {unlocked && (
          <>
            <div className="card stack">
              <div className="spread">
                <h3>Round status</h3>
                <span className="badge">{data.round.status === 'setup' ? 'Setup' : 'Live'}</span>
              </div>
              <p className="muted">
                {data.round.status === 'setup'
                  ? 'Set the format, course and fourballs now. Players can see their group, and scoring stays closed until you start.'
                  : 'The round is live. You can still drop, substitute or move players without recreating the round.'}
              </p>
              <p>{data.courseTeeBanner || formatCourseTeeBanner(data.course, data.tee)}</p>
              {data.round.status === 'setup' && (
                <button className="btn" onClick={async () => {
                  try {
                    setData(await api.startRound(code, data.round.id));
                    setMessage('Round started. Players can enter scores.');
                  } catch (err) {
                    setMessage(err.message);
                  }
                }}>Start the round</button>
              )}
            </div>

            <div className="card stack">
              <h3>Weekly format feeder</h3>
              <p className="muted">Type or paste the weekly format in plain English. Check the preview, then apply it.</p>
              {FORMAT_CARDS.map((format) => (
                <OptionCard
                  key={format.id}
                  selected={text === format.text}
                  title={format.name}
                  desc={format.desc}
                  onClick={() => setText(format.text)}
                />
              ))}
              <div className="round-switch">
                {quick.map((q) => (
                  <button key={q.id} className={`chip ${text === q.text ? 'active' : ''}`} onClick={() => setText(q.text)}>{q.label}</button>
                ))}
              </div>
              <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="4-ball shambles, 85% handicap, 3 drives each, best 2 stableford count, all 4 on par 3s" />
              {preview && (
                <FormatRuleControls
                  format={preview}
                  allowance={allowance}
                  minDrives={minDrives}
                  scrambleUseTeamSplit={scrambleUseTeamSplit}
                  onAllowance={(value) => applyOrganiserRules({ allowance: value, scrambleUseTeamSplit: preview.family === 'scramble' ? false : scrambleUseTeamSplit })}
                  onMinDrives={(value) => applyOrganiserRules({ minDrives: value })}
                  onScrambleMode={(useSplit) => applyOrganiserRules({ scrambleUseTeamSplit: useSplit, allowance: useSplit ? 100 : allowance })}
                />
              )}
              {preview && (
                <div className="stack preview">
                  <h3>How this round will score</h3>
                  <ul>
                    {preview.preview.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                  <button className="btn" onClick={async () => {
                    const payload = await api.applyFormat(code, {
                      text,
                      roundId: data.round.id,
                      handicapAllowance: preview.family === 'scramble' && scrambleUseTeamSplit ? 100 : allowance,
                      minDrivesPerPlayer: needsDriveControl(preview) ? minDrives : 0,
                      scrambleUseTeamSplit: preview.family === 'scramble' ? scrambleUseTeamSplit : false,
                    });
                    setData(payload);
                    setMessage('Format applied. Handicaps recalculated.');
                  }}>Confirm and apply</button>
                  <button className="btn ghost" onClick={async () => {
                    await api.savePreset(code, {
                      name: preview.name,
                      text,
                      format: preview,
                      handicapAllowance: preview.family === 'scramble' && scrambleUseTeamSplit ? 100 : allowance,
                      minDrivesPerPlayer: needsDriveControl(preview) ? minDrives : 0,
                      scrambleUseTeamSplit: preview.family === 'scramble' ? scrambleUseTeamSplit : false,
                    });
                    setMessage('Saved as a society preset.');
                  }}>Save preset</button>
                </div>
              )}
              {!!data.presets?.length && (
                <div className="stack">
                  {data.presets.map((p) => <OptionCard key={p.id} selected={false} title={p.name} onClick={() => setText(p.formatText)} />)}
                </div>
              )}
            </div>

            <div className="card stack">
              <h3>Course, tee and blackout</h3>
              <RoundSwitcher data={data} update={update} />
              <CoursePicker
                courses={courses}
                value={data.round.courseId}
                onChange={async (courseId) => {
                  const course = courses.find((item) => item.id === courseId);
                  setData(await api.setup(code, { courseId, teeId: defaultTeeId(course), roundId: data.round.id }));
                }}
              />
              <TeePicker
                tees={data.course?.tees || []}
                value={data.round.teeId}
                onChange={async (teeId) => {
                  setData(await api.setup(code, { teeId, roundId: data.round.id }));
                  setMessage('Tee updated. Handicaps recalculated from that tee’s Slope, Course Rating and Par.');
                }}
              />
              <label className="field">Closing-holes blackout
                <select
                  value={data.event.blackoutAfterHole ?? 'off'}
                  onChange={async (e) => setData(await api.setup(code, { blackoutAfterHole: e.target.value === 'off' ? 'off' : Number(e.target.value) }))}
                >
                  <option value="off">Off</option>
                  {[12, 13, 14, 15, 16].map((n) => <option key={n} value={n}>After hole {n}</option>)}
                </select>
              </label>
              <button className="btn" onClick={async () => {
                try {
                  setData(await api.reveal(code, pin || session.demoPin));
                  setMessage('Final leaderboard revealed.');
                } catch (err) {
                  setMessage(err.message);
                }
              }}>Reveal the final board</button>
            </div>

            <FourballBoard code={code} data={data} setData={setData} setMessage={setMessage} />

            <div className="card stack">
              <h3>Players and ghosts</h3>
              <div className="row">
                <input placeholder="Name" value={playerForm.name} onChange={(e) => setPlayerForm({ ...playerForm, name: e.target.value })} />
                <input type="number" step="0.1" value={playerForm.handicapIndex} onChange={(e) => setPlayerForm({ ...playerForm, handicapIndex: e.target.value })} />
              </div>
              <OptionCard selected={playerForm.isGhost} title="Ghost player" desc="Net par, blind draw or field average." onClick={() => setPlayerForm({ ...playerForm, isGhost: !playerForm.isGhost })} />
              {playerForm.isGhost && (
                <>
                  <OptionCard selected={playerForm.ghostRule === 'net_par'} title="Net par" onClick={() => setPlayerForm({ ...playerForm, ghostRule: 'net_par' })} />
                  <OptionCard selected={playerForm.ghostRule === 'blind_draw'} title="Blind draw" onClick={() => setPlayerForm({ ...playerForm, ghostRule: 'blind_draw' })} />
                  <OptionCard selected={playerForm.ghostRule === 'field_average'} title="Field average" onClick={() => setPlayerForm({ ...playerForm, ghostRule: 'field_average' })} />
                </>
              )}
              <button className="btn" onClick={async () => {
                setData(await api.addPlayer(code, playerForm));
                setPlayerForm({ ...playerForm, name: '' });
              }}>Add player</button>
              <button className="btn ghost" onClick={async () => setData(await api.autoGroups(code, data.round.id))}>Fill the fourballs</button>
              {data.players.map((player) => (
                <HandicapEditor
                  key={player.id}
                  player={player}
                  roundId={data.round.id}
                  code={code}
                  api={api}
                  setData={setData}
                  setMessage={setMessage}
                  courseTees={data.course?.tees || []}
                  roundTee={data.tee}
                />
              ))}
            </div>

            <div className="card stack">
              <h3>Custom course and slope</h3>
              <CustomCourseForm onSaved={async () => {
                const list = await api.courses();
                setCourses(list.courses);
                setMessage('Course saved.');
              }} />
            </div>

            {data.event.kind === 'trip' && (
              <button className="btn" onClick={async () => setData(await api.addRound(code, {
                formatText: text,
                handicapAllowance: preview?.family === 'scramble' && scrambleUseTeamSplit ? 100 : allowance,
                minDrivesPerPlayer: needsDriveControl(preview) ? minDrives : 0,
                scrambleUseTeamSplit: preview?.family === 'scramble' ? scrambleUseTeamSplit : false,
              }))}>Add a trip round</button>
            )}
            {message && <p className="success">{message}</p>}
          </>
        )}
      </div>
    </Shell>
  );
}

function CustomCourseForm({ onSaved }) {
  const [name, setName] = useState('');
  const [slope, setSlope] = useState(130);
  const [cr, setCr] = useState(71.2);
  const [par, setPar] = useState(72);
  return (
    <div className="stack">
      <input placeholder="Course name" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="row">
        <input type="number" value={slope} onChange={(e) => setSlope(e.target.value)} placeholder="Slope" />
        <input type="number" value={cr} onChange={(e) => setCr(e.target.value)} placeholder="CR" />
        <input type="number" value={par} onChange={(e) => setPar(e.target.value)} placeholder="Par" />
      </div>
      <button className="btn" onClick={async () => {
        const sis = [7, 11, 3, 15, 1, 13, 9, 17, 5, 8, 12, 4, 16, 2, 14, 10, 18, 6];
        const holes = sis.map((strokeIndex, i) => ({ number: i + 1, par: i % 6 === 2 ? 3 : i % 6 === 3 ? 5 : 4, strokeIndex }));
        await api.saveCourse({
          name,
          location: 'Custom',
          tees: [
            { id: 'white', name: 'White / Championship', colour: 'white', slopeRating: Number(slope) + 5, courseRating: Number(cr) + 1.5, par: Number(par), holes },
            { id: 'yellow', name: 'Yellow / Medal', colour: 'yellow', slopeRating: Number(slope), courseRating: Number(cr), par: Number(par), holes },
            { id: 'red', name: 'Red / Forward', colour: 'red', slopeRating: Math.max(55, Number(slope) - 5), courseRating: Number(cr) + 0.8, par: Number(par), holes },
          ],
        });
        onSaved();
      }}>Save custom course</button>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/start" element={<StartRoundPage />} />
      <Route path="/society/new" element={<CreateSocietyPage />} />
      <Route path="/s/:code/season" element={<SocietySeasonPage />} />
      <Route path="/s/:code/roster" element={<SocietyRosterPage />} />
      <Route path="/s/:code/rounds" element={<SocietyRoundsPage />} />
      <Route path="/s/:code/admin" element={<SocietyAdminPage />} />
      <Route path="/s/:code/start" element={<SocietyStartRoundPage />} />
      <Route path="/s/:code" element={<SocietySeasonPage />} />
      <Route path="/e/:code/join" element={<JoinPage />} />
      <Route path="/e/:code/scorecard" element={<ScorecardPage />} />
      <Route path="/e/:code/leaderboard" element={<LeaderboardPage />} />
      <Route path="/e/:code/groups" element={<GroupsPage />} />
      <Route path="/e/:code/handicaps" element={<HandicapsPage />} />
      <Route path="/e/:code/organiser" element={<OrganiserPage />} />
      <Route path="/e/:code" element={<Navigate to="scorecard" replace />} />
    </Routes>
  );
}
