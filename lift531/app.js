/* 531 Trainer: a guided, week-by-week barbell program built on Jim Wendler's 5/3/1.
   Everything runs locally: state lives in localStorage, nothing is sent anywhere. */

/* ============================================================ 1. PROGRAM MODEL */

const LIFTS = [
  { id: 'press',    name: 'Overhead Press', short: 'Press',    body: 'upper', cue: 'Squeeze glutes, head through at lockout.' },
  { id: 'deadlift', name: 'Deadlift',       short: 'Deadlift', body: 'lower', cue: 'Chest up, bar over midfoot, push the floor away.' },
  { id: 'bench',    name: 'Bench Press',    short: 'Bench',    body: 'upper', cue: 'Shoulder blades pinned, bar to the lower chest.' },
  { id: 'squat',    name: 'Squat',          short: 'Squat',    body: 'lower', cue: 'Big breath, brace, sit between the hips.' },
];
const LIFT = Object.fromEntries(LIFTS.map((l) => [l.id, l]));

// The four-week wave. Percentages are of the TRAINING MAX, never the true 1RM.
const WEEKS = [
  { n: 1, title: 'Fives',  scheme: '5 / 5 / 5+',  sets: [{ pct: 0.65, reps: 5 }, { pct: 0.75, reps: 5 }, { pct: 0.85, reps: 5, amrap: true }] },
  { n: 2, title: 'Threes', scheme: '3 / 3 / 3+',  sets: [{ pct: 0.70, reps: 3 }, { pct: 0.80, reps: 3 }, { pct: 0.90, reps: 3, amrap: true }] },
  { n: 3, title: 'Five-Three-One', scheme: '5 / 3 / 1+', sets: [{ pct: 0.75, reps: 5 }, { pct: 0.85, reps: 3 }, { pct: 0.95, reps: 1, amrap: true }] },
  { n: 4, title: 'Deload', scheme: '5 / 5 / 5',   deload: true, sets: [{ pct: 0.40, reps: 5 }, { pct: 0.50, reps: 5 }, { pct: 0.60, reps: 5 }] },
];
const WARMUP = [{ pct: 0.40, reps: 5 }, { pct: 0.50, reps: 5 }, { pct: 0.60, reps: 3 }];

const WEEK_NOTE = {
  1: 'Leave a couple of reps in the tank on the first two sets. The last set is the workout: as many good reps as you can hold form for.',
  2: 'Heavier, fewer reps. Same rule on the last set: stop when the bar slows badly or your form breaks.',
  3: 'The heaviest day of the cycle. One rep is a success; everything past it is a bonus and a new record.',
  4: 'Deload. It is meant to feel easy. Do not add weight, do not chase reps. This is the week that lets the next cycle happen.',
};

// Assistance templates. `main` sets are computed from the training max.
const TEMPLATES = {
  none: {
    name: 'Just the main lift',
    blurb: 'Wendler calls this "Jack Shit". In and out in 30 minutes. A fine place to start.',
    work: () => [],
  },
  triumvirate: {
    name: 'The Triumvirate',
    blurb: 'The main lift plus two assistance exercises. The default in the 5/3/1 book, and the best all-round starting point.',
    work: (lift) => ({
      press:    [{ name: 'Dips', sets: 5, reps: 15, note: 'Bands or a machine are fine if bodyweight dips are out of reach.' }, { name: 'Chin-ups', sets: 5, reps: 10, note: 'Assisted or inverted rows if needed.' }],
      deadlift: [{ name: 'Good Mornings', sets: 5, reps: 12, note: 'Light. This is a hamstring exercise, not a second deadlift.' }, { name: 'Hanging Leg Raises', sets: 5, reps: 15 }],
      bench:    [{ name: 'Dumbbell Bench Press', sets: 5, reps: 15 }, { name: 'Dumbbell Row', sets: 5, reps: 10 }],
      squat:    [{ name: 'Leg Press', sets: 5, reps: 15 }, { name: 'Leg Curl', sets: 5, reps: 10 }],
    }[lift]),
  },
  bbb: {
    name: 'Boring But Big',
    blurb: 'Five sets of ten on the same lift at half your training max, then one accessory. Brutal, simple, and it builds real size.',
    bbbPct: 0.5,
    work: (lift) => ({
      press:    [{ name: 'Chin-ups', sets: 5, reps: 10 }],
      deadlift: [{ name: 'Hanging Leg Raises', sets: 5, reps: 15 }],
      bench:    [{ name: 'Dumbbell Row', sets: 5, reps: 10 }],
      squat:    [{ name: 'Leg Curl', sets: 5, reps: 10 }],
    }[lift]),
  },
};

const UNITS = {
  lb: { bar: 45, round: 5,   plates: [45, 35, 25, 10, 5, 2.5], upInc: 5,   lowInc: 10, label: 'lb' },
  kg: { bar: 20, round: 2.5, plates: [25, 20, 15, 10, 5, 2.5, 1.25], upInc: 2.5, lowInc: 5, label: 'kg' },
};

const SESSIONS_PER_CYCLE = WEEKS.length * LIFTS.length; // 16
const FOUNDATION_CYCLES = 3; // "the first twelve weeks", the C25K-style graduation point

/* ============================================================ 2. MATH */

const round5 = (n) => Math.round(n * 100) / 100;

function roundLoad(weight, state) {
  const inc = UNITS[state.units].round;
  const bar = state.bar;
  if (!Number.isFinite(weight)) return bar;
  return Math.max(bar, Math.round(weight / inc) * inc);
}

// Epley. Wendler uses this to turn an all-out set into a record you can compare.
function e1rm(weight, reps) {
  if (!weight || !reps) return 0;
  if (reps === 1) return weight;
  return Math.round(weight * reps * 0.0333 + weight);
}

// Reps needed at `weight` to beat an estimated max of `target`. Walks the same
// rounded e1rm the record is judged on, so the number it promises is actually true.
function repsToBeat(weight, target) {
  if (!weight || !target || weight <= 0) return null;
  for (let r = 1; r <= 30; r += 1) if (e1rm(weight, r) > target) return r;
  return null;
}

function plateBreakdown(total, state) {
  const perSide = (total - state.bar) / 2;
  if (perSide < 0.01) return { plates: [], short: 0, bareBar: perSide > -0.01 };
  let left = perSide;
  const out = [];
  for (const p of UNITS[state.units].plates) {
    while (left >= p - 1e-6) { out.push(p); left = round5(left - p); }
  }
  return { plates: out, short: left, bareBar: false };
}

function plateText(total, state) {
  const b = plateBreakdown(total, state);
  if (b.bareBar) return 'empty bar';
  if (!b.plates.length) return 'below bar weight';
  const counts = [];
  for (const p of b.plates) {
    const last = counts[counts.length - 1];
    if (last && last.p === p) last.n += 1; else counts.push({ p, n: 1 });
  }
  const txt = counts.map((c) => (c.n > 1 ? `${c.n}×${fmtPlate(c.p)}` : fmtPlate(c.p))).join(' + ');
  return `${txt} a side${b.short > 0.01 ? ` (${fmtPlate(b.short)} short)` : ''}`;
}

const fmtPlate = (n) => (Number.isInteger(n) ? String(n) : String(n));
const fmtW = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

/* ============================================================ 3. STATE */

const KEY = 'lift531.v1';
const DEFAULTS = () => ({
  v: 1,
  units: 'lb',
  bar: 45,
  tmPct: 0.9,
  template: 'triumvirate',
  daysPerWeek: 4,
  warmups: true,
  restMain: 180,
  restAssist: 90,
  sound: true,
  keepAwake: true,
  tms: {},
  cycle: 0,      // 0-indexed
  weekIdx: 0,    // 0..3
  dayIdx: 0,     // 0..3
  history: [],   // completed sessions
  tmLog: [],     // { cycle, tms:{...} } recorded at the head of every cycle
  active: null,  // session in progress
  started: null, // ISO date the program began
  theme: 'auto',
});

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS();
    const parsed = JSON.parse(raw);
    return { ...DEFAULTS(), ...parsed };
  } catch (err) {
    console.warn('531: could not read saved state', err);
    return DEFAULTS();
  }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (err) { console.warn('531: could not save state', err); }
}

const isSetUp = () => Object.keys(state.tms || {}).length === LIFTS.length;

/* ============================================================ 4. SESSION BUILDER */

function positionAt(cycle, weekIdx, dayIdx) {
  return { cycle, weekIdx, dayIdx, week: WEEKS[weekIdx], lift: LIFTS[dayIdx] };
}
const currentPosition = () => positionAt(state.cycle, state.weekIdx, state.dayIdx);

function nextPosition(pos) {
  let { cycle, weekIdx, dayIdx } = pos;
  dayIdx += 1;
  if (dayIdx >= LIFTS.length) { dayIdx = 0; weekIdx += 1; }
  if (weekIdx >= WEEKS.length) { weekIdx = 0; cycle += 1; }
  return positionAt(cycle, weekIdx, dayIdx);
}

const globalIndex = (cycle, weekIdx, dayIdx) => cycle * SESSIONS_PER_CYCLE + weekIdx * LIFTS.length + dayIdx;

function buildSession(pos) {
  const tm = state.tms[pos.lift.id];
  const sets = [];

  if (state.warmups && !pos.week.deload) {
    WARMUP.forEach((w, i) => sets.push({
      key: `wu${i}`, group: 'warmup', label: `W${i + 1}`,
      weight: roundLoad(tm * w.pct, state), reps: w.reps, pct: w.pct, rest: 60,
    }));
  }

  pos.week.sets.forEach((s, i) => sets.push({
    key: `m${i}`, group: 'main', label: String(i + 1),
    weight: roundLoad(tm * s.pct, state), reps: s.reps, pct: s.pct,
    amrap: !!s.amrap, rest: state.restMain,
  }));

  const tpl = TEMPLATES[state.template];
  if (state.template === 'bbb') {
    const w = roundLoad(tm * tpl.bbbPct, state);
    for (let i = 0; i < 5; i += 1) sets.push({
      key: `bbb${i}`, group: 'assist', label: `S${i + 1}`,
      name: `${pos.lift.short} — Boring But Big`,
      weight: w, reps: 10, pct: tpl.bbbPct, setNo: i + 1, ofSets: 5,
      note: i === 0 ? 'Same lift, half the training max, ten reps at a time. Keep the rest short.' : undefined,
      rest: state.restAssist,
    });
  }
  (tpl.work(pos.lift.id) || []).forEach((ex, xi) => {
    for (let i = 0; i < ex.sets; i += 1) sets.push({
      key: `a${xi}_${i}`, group: 'assist', label: `${String.fromCharCode(65 + xi)}${i + 1}`,
      name: ex.name, reps: ex.reps, setNo: i + 1, ofSets: ex.sets,
      note: i === 0 ? ex.note : undefined, rest: state.restAssist,
    });
  });

  return { pos, tm, sets };
}

/* ============================================================ 5. PROGRESSION */

function increment(liftId) {
  const u = UNITS[state.units];
  return LIFT[liftId].body === 'upper' ? u.upInc : u.lowInc;
}

/* End of a cycle: every lift that hit its prescribed reps on all three "+" sets
   moves up. Any lift you missed reps on gets cut back to 90%, which is Wendler's reset. */
function rollCycle(finishedCycle) {
  const changes = [];
  for (const l of LIFTS) {
    const amraps = state.history.filter(
      (h) => h.cycle === finishedCycle && h.lift === l.id && h.amrapTarget,
    );
    const missed = amraps.some((h) => h.amrapReps < h.amrapTarget);
    const from = state.tms[l.id];
    const to = missed ? roundLoad(from * 0.9, state) : roundLoad(from + increment(l.id), state);
    state.tms[l.id] = to;
    changes.push({ lift: l.id, from, to, missed });
  }
  state.tmLog.push({ cycle: finishedCycle + 1, tms: { ...state.tms } });
  return changes;
}

function finishSession(session, results) {
  const pos = session.pos;
  const amrapSet = session.sets.find((s) => s.amrap);
  const amrapReps = amrapSet ? results.reps[amrapSet.key] ?? 0 : 0;
  const est = amrapSet ? e1rm(amrapSet.weight, amrapReps) : 0;
  const priorBest = bestE1rm(pos.lift.id);
  const isPR = !!est && est > priorBest;

  const record = {
    id: `${Date.now()}`,
    date: new Date().toISOString(),
    cycle: pos.cycle, week: pos.week.n, dayIdx: pos.dayIdx, lift: pos.lift.id,
    tm: session.tm,
    idx: globalIndex(pos.cycle, pos.weekIdx, pos.dayIdx),
    completed: session.sets.filter((s) => results.done[s.key]).length,
    total: session.sets.length,
    volume: session.sets.reduce((sum, s) => {
      if (!results.done[s.key] || !s.weight) return sum;
      const reps = s.amrap ? amrapReps : s.reps;
      return sum + s.weight * reps;
    }, 0),
    amrapWeight: amrapSet ? amrapSet.weight : null,
    amrapReps: amrapSet ? amrapReps : null,
    amrapTarget: amrapSet ? amrapSet.reps : null,
    e1rm: est || null,
    pr: isPR,
  };

  state.history.push(record);

  const next = nextPosition(pos);
  let cycleChanges = null;
  if (next.cycle !== pos.cycle) cycleChanges = rollCycle(pos.cycle);
  state.cycle = next.cycle; state.weekIdx = next.weekIdx; state.dayIdx = next.dayIdx;
  state.active = null;
  save();
  return { record, cycleChanges, next };
}

const bestE1rm = (liftId) =>
  state.history.reduce((m, h) => (h.lift === liftId && h.e1rm > m ? h.e1rm : m), 0);

const bestRecord = (liftId) =>
  state.history.filter((h) => h.lift === liftId && h.e1rm)
    .sort((a, b) => b.e1rm - a.e1rm)[0] || null;

const doneSet = () => new Set(state.history.map((h) => h.idx));

/* ============================================================ 6. VIEW PLUMBING */

const view = () => document.getElementById('view');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const say = (msg) => { const l = document.getElementById('live'); if (l) l.textContent = msg; };
const u = () => UNITS[state.units].label;

function render(html, { tab } = {}) {
  const el = view();
  el.innerHTML = html;
  el.classList.remove('view-enter');
  void el.offsetWidth;
  el.classList.add('view-enter');
  document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  document.body.classList.toggle('in-session', tab === undefined);
  window.scrollTo(0, 0);
}

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd']; const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/* ============================================================ 7. TODAY */

function viewToday() {
  if (!isSetUp()) return viewOnboard();

  const pos = currentPosition();
  const session = buildSession(pos);
  const topSet = session.sets.filter((s) => s.group === 'main').pop();
  const done = doneSet();
  const inCycleDone = state.history.filter((h) => h.cycle === pos.cycle).length;
  const totalDone = state.history.length;
  const foundationTotal = FOUNDATION_CYCLES * SESSIONS_PER_CYCLE;
  const foundationPct = Math.min(100, Math.round((totalDone / foundationTotal) * 100));
  const resuming = state.active && state.active.idx === globalIndex(pos.cycle, pos.weekIdx, pos.dayIdx);

  const grid = WEEKS.map((w, wi) => `
    <tr>
      <td class="week-label">Wk ${w.n}${w.deload ? ' · deload' : ''}</td>
      ${LIFTS.map((l, di) => {
        const gi = globalIndex(pos.cycle, wi, di);
        const isNow = wi === pos.weekIdx && di === pos.dayIdx;
        const isDone = done.has(gi);
        return `<td><span class="dot ${isDone ? 'done' : ''} ${isNow ? 'now' : ''}" title="Week ${w.n} · ${esc(l.name)}">${isDone ? '✓' : isNow ? '▸' : ''}</span></td>`;
      }).join('')}
    </tr>`).join('');

  return `
    <p class="kicker">Cycle ${pos.cycle + 1} · Week ${pos.week.n} of 4 · Day ${pos.dayIdx + 1} of 4</p>

    <section class="card session-card">
      <p class="eyebrow">${resuming ? 'In progress' : 'Today’s session'}</p>
      <h2>${esc(pos.lift.name)}</h2>
      <p class="scheme">${pos.week.scheme.split(' / ').map((x) => `<span>${x}</span>`).join('<em class="muted">/</em>')}</p>
      <div class="topset">
        <div>
          <p class="lbl">Top set</p>
          <p class="big num">${fmtW(topSet.weight)} <small class="muted">${u()}</small> × ${topSet.reps}${topSet.amrap ? '+' : ''}</p>
        </div>
        <div style="text-align:right">
          <p class="lbl">Training max</p>
          <p class="big num">${fmtW(session.tm)}</p>
        </div>
      </div>
      <p class="small muted">${esc(WEEK_NOTE[pos.week.n])}</p>
      <div class="button-row">
        <button class="button button-primary" data-act="start">${resuming ? 'Resume session' : 'Start session'} <span aria-hidden="true">→</span></button>
      </div>
      <div class="button-row two">
        <button class="button button-quiet" data-act="preview">See the whole session</button>
        <button class="button button-quiet" data-act="skip">Skip to next day</button>
      </div>
    </section>

    <section class="section">
      <h2>Cycle ${pos.cycle + 1}</h2>
      <div class="cycle-grid">
        <table>
          <thead><tr><th></th>${LIFTS.map((l) => `<th>${esc(l.short)}</th>`).join('')}</tr></thead>
          <tbody>${grid}</tbody>
        </table>
      </div>
      <p class="small muted" style="margin-top:.6rem">${inCycleDone} of ${SESSIONS_PER_CYCLE} sessions done this cycle · ${state.daysPerWeek} days a week means roughly ${Math.ceil(SESSIONS_PER_CYCLE / state.daysPerWeek)} weeks per cycle.</p>

      <div class="foundation">
        <p class="eyebrow">${totalDone >= foundationTotal ? 'Foundation complete' : 'First twelve weeks'}</p>
        <div class="bar"><i style="width:${foundationPct}%"></i></div>
        <p class="small muted">${totalDone >= foundationTotal
          ? `You have finished ${FOUNDATION_CYCLES} full cycles. From here it is the same wave, heavier every time.`
          : `${totalDone} of ${foundationTotal} sessions. Three cycles is the point where the program has genuinely taught you something.`}</p>
      </div>
    </section>

    ${recentLog(4)}
  `;
}

function recentLog(n) {
  const items = state.history.slice(-n).reverse();
  if (!items.length) return '';
  return `
    <section class="section">
      <h2>Recently</h2>
      ${items.map((h) => `
        <div class="log-item">
          <span class="when">${fmtDate(h.date)}</span>
          <span class="what">${esc(LIFT[h.lift].short)} · wk ${h.week}${h.pr ? ' <span class="tag tag-signal">PR</span>' : ''}</span>
          <span class="res num">${h.amrapReps != null ? `${fmtW(h.amrapWeight)}×${h.amrapReps}` : 'deload'}</span>
        </div>`).join('')}
    </section>`;
}

/* ============================================================ 8. SESSION PLAYER */

let liveSession = null; // built session for the active workout

function ensureActive(pos) {
  const idx = globalIndex(pos.cycle, pos.weekIdx, pos.dayIdx);
  if (!state.active || state.active.idx !== idx) {
    state.active = { idx, done: {}, reps: {}, startedAt: new Date().toISOString() };
    save();
  }
  return state.active;
}

function viewSession() {
  if (!isSetUp()) return viewOnboard();
  const pos = currentPosition();
  liveSession = buildSession(pos);
  const active = ensureActive(pos);
  return sessionMarkup(liveSession, active);
}

function sessionMarkup(session, active, readonly) {
  const groups = [
    { id: 'warmup', title: 'Warm-up', hint: 'Move, do not grind.' },
    { id: 'main',   title: `Main work — ${session.pos.week.scheme}`, hint: `Training max ${fmtW(session.tm)} ${u()}` },
    { id: 'assist', title: 'Assistance', hint: TEMPLATES[state.template].name },
  ];
  const total = session.sets.length;
  const doneCount = session.sets.filter((s) => active.done[s.key]).length;
  const firstUndone = session.sets.find((s) => !active.done[s.key]);

  const body = groups.map((g) => {
    const sets = session.sets.filter((s) => s.group === g.id);
    if (!sets.length) return '';
    let lastName = null;
    return `
      <div class="set-group">
        <h3><span>${esc(g.title)}</span><span>${esc(g.hint)}</span></h3>
        <ul class="set-list">
          ${sets.map((s) => {
            const isDone = !!active.done[s.key];
            const showName = s.name && s.name !== lastName;
            if (s.name) lastName = s.name;
            const reps = s.amrap
              ? (active.reps[s.key] != null ? `${active.reps[s.key]} reps` : `${s.reps}+`)
              : `× ${s.reps}`;
            return `
              ${showName ? `<li class="set-note">${esc(s.name)}${s.note ? ` — ${esc(s.note)}` : ''}</li>` : ''}
              <li>
                <button class="set ${isDone ? 'done' : ''} ${s.amrap ? 'amrap' : ''} ${firstUndone && firstUndone.key === s.key ? 'current' : ''}"
                        data-set="${s.key}" aria-pressed="${isDone}">
                  <span class="idx">${esc(s.label)}</span>
                  <span>
                    <span class="weight num">${s.weight
                      ? `${fmtW(s.weight)} <em>${u()}</em>`
                      : `<em>Set ${s.setNo} of ${s.ofSets}</em>`}</span>
                    ${s.weight ? `<span class="plates">${esc(plateText(s.weight, state))}</span>` : ''}
                  </span>
                  <span style="display:flex;align-items:center;gap:.7rem">
                    <span class="reps num">${reps}</span>
                    <span class="check" aria-hidden="true">✓</span>
                  </span>
                </button>
              </li>`;
          }).join('')}
        </ul>
      </div>`;
  }).join('');

  const dock = `
    <div class="dock">
      <div class="dock-inner">
        <div id="timerSlot"></div>
        <button class="button ${doneCount === total ? 'button-primary' : ''}" data-act="finish">
          Finish session <span class="num" aria-hidden="true">${doneCount}/${total}</span>
        </button>
      </div>
    </div>`;

  return `
    <div class="session-head">
      <div>
        <p class="eyebrow">Cycle ${session.pos.cycle + 1} · Week ${session.pos.week.n} · ${esc(session.pos.week.title)}</p>
        <h1>${esc(session.pos.lift.name)}</h1>
      </div>
      ${readonly ? '' : '<button class="icon-button" data-act="quit" aria-label="Leave session" title="Leave session"><span aria-hidden="true">&#10005;</span></button>'}
    </div>
    <p class="small muted" style="margin-top:.5rem">${esc(session.pos.lift.cue)}</p>
    ${body}
    <details class="explainer">
      <summary>What the “+” set is for</summary>
      <div class="body">
        <p>The last main set is an all-out set: you do the prescribed reps and then keep going while the reps stay clean. It is how the program measures you, and it is where the progress comes from.</p>
        <p>Stop when a rep slows to a crawl or your form changes. A missed rep costs you more than the extra rep was worth.</p>
      </div>
    </details>

    ${readonly ? '' : dock}`;
}

function refreshSession() {
  const el = view();
  const scroll = window.scrollY;
  el.innerHTML = sessionMarkup(liveSession, state.active);
  if (timer.active) timer.paint();
  window.scrollTo(0, scroll);
}

function toggleSet(key) {
  const set = liveSession.sets.find((s) => s.key === key);
  if (!set) return;
  if (state.active.done[key]) {
    delete state.active.done[key];
    delete state.active.reps[key];
    save(); refreshSession();
    return;
  }
  if (set.amrap) { openRepSheet(set); return; }
  state.active.done[key] = true;
  save(); refreshSession();
  timer.start(set.rest, `Rest · next: ${nextSetLabel(key)}`);
}

function nextSetLabel(afterKey) {
  const i = liveSession.sets.findIndex((s) => s.key === afterKey);
  const next = liveSession.sets.slice(i + 1).find((s) => !state.active.done[s.key]);
  if (!next) return 'last set done';
  return next.weight ? `${fmtW(next.weight)} ${u()} × ${next.reps}${next.amrap ? '+' : ''}` : `${next.name || 'assistance'} × ${next.reps}`;
}

/* --- all-out set: rep entry --- */
function openRepSheet(set) {
  const prior = bestE1rm(liveSession.pos.lift.id);
  const need = repsToBeat(set.weight, prior);
  let val = state.active.reps[set.key] ?? set.reps;

  const host = document.createElement('div');
  host.className = 'sheet-backdrop';
  host.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Log your all-out set">
      <p class="eyebrow">All-out set · ${fmtW(set.weight)} ${u()}</p>
      <h3>How many reps did you get?</h3>
      <div class="stepper">
        <button type="button" data-step="-1" aria-label="One fewer rep">−</button>
        <span class="val num" id="repVal">${val}</span>
        <button type="button" data-step="1" aria-label="One more rep">+</button>
      </div>
      <p class="pr-line" id="prLine"></p>
      <div class="button-row two">
        <button class="button button-quiet" data-sheet="cancel">Cancel</button>
        <button class="button button-primary" data-sheet="save">Log it</button>
      </div>
    </div>`;
  document.body.appendChild(host);

  const paint = () => {
    host.querySelector('#repVal').textContent = val;
    const est = e1rm(set.weight, val);
    const line = host.querySelector('#prLine');
    if (val < set.reps) line.innerHTML = `Below the ${set.reps} you were after. Log it honestly, because the program adjusts to it.`;
    else if (prior && need) line.innerHTML = est > prior
      ? `<strong>New record.</strong> Estimated max ${est} ${u()}, past your old ${prior}.`
      : `Estimated max ${est} ${u()}. ${need} reps beats your record of ${prior}.`;
    else line.innerHTML = `Estimated max ${est} ${u()}.`;
  };
  paint();

  host.addEventListener('click', (e) => {
    if (e.target === host) { host.remove(); return; }
    const step = e.target.closest('[data-step]');
    if (step) { val = Math.max(0, val + Number(step.dataset.step)); paint(); return; }
    const act = e.target.closest('[data-sheet]');
    if (!act) return;
    if (act.dataset.sheet === 'save') {
      state.active.done[set.key] = true;
      state.active.reps[set.key] = val;
      save(); host.remove(); refreshSession();
      timer.start(set.rest, `Rest · next: ${nextSetLabel(set.key)}`);
      say(`${val} reps logged.`);
    } else host.remove();
  });
}

/* ============================================================ 9. REST TIMER */

const timer = {
  active: false, total: 0, endsAt: 0, label: '', handle: null, warned: false,

  start(seconds, label) {
    if (!seconds) return;
    this.active = true; this.total = seconds; this.label = label; this.warned = false;
    this.endsAt = Date.now() + seconds * 1000;
    clearInterval(this.handle);
    this.handle = setInterval(() => this.tick(), 250);
    keepAwake(true);
    this.paint();
  },
  stop() {
    this.active = false; clearInterval(this.handle); this.handle = null; this.paint();
  },
  add(seconds) {
    if (!this.active) return;
    this.endsAt += seconds * 1000;
    this.total += seconds;
    this.paint();
  },
  remaining() { return Math.max(0, Math.ceil((this.endsAt - Date.now()) / 1000)); },

  tick() {
    const left = this.remaining();
    if (left <= 3 && left > 0 && !this.warned) { this.warned = true; beep(660, 0.08); }
    if (left <= 0) {
      this.stop();
      beep(880, 0.35);
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      say('Rest is over.');
      return;
    }
    this.paint();
  },

  paint() {
    const slot = document.getElementById('timerSlot');
    if (!slot) return;
    if (!this.active) { slot.innerHTML = ''; return; }
    const left = this.remaining();
    const frac = this.total ? left / this.total : 0;
    const r = 20, c = 2 * Math.PI * r;
    const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
    slot.innerHTML = `
      <div class="timer">
        <svg class="ring" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="var(--line)" stroke-width="3"></circle>
          <circle cx="24" cy="24" r="${r}" fill="none" stroke="var(--signal)" stroke-width="3"
                  stroke-linecap="butt" stroke-dasharray="${c.toFixed(1)}"
                  stroke-dashoffset="${(c * (1 - frac)).toFixed(1)}"
                  transform="rotate(-90 24 24)"></circle>
        </svg>
        <div class="read">
          <span class="t num">${mm}:${ss}</span>
          <span class="l">${esc(this.label)}</span>
        </div>
        <div class="acts">
          <button type="button" data-act="timer-add">+30s</button>
          <button type="button" data-act="timer-skip">Skip</button>
        </div>
      </div>`;
  },
};

let audioCtx = null;
function beep(freq, dur) {
  if (!state.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine'; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(); osc.stop(audioCtx.currentTime + dur + 0.02);
  } catch (err) { /* audio is a nicety, never a blocker */ }
}

let wakeLock = null;
async function keepAwake(on) {
  if (!state.keepAwake || !('wakeLock' in navigator)) return;
  try {
    if (on && !wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (err) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.body.classList.contains('in-session')) keepAwake(true);
});

/* ============================================================ 10. SUMMARY */

let lastResult = null;

function viewSummary() {
  if (!lastResult) { location.hash = '#/today'; return undefined; }
  const { record, cycleChanges, next } = lastResult;
  const lift = LIFT[record.lift];
  const prior = state.history.filter((h) => h.lift === record.lift && h.id !== record.id);
  const priorBest = prior.reduce((m, h) => (h.e1rm > m ? h.e1rm : m), 0);

  return `
    <p class="kicker">Session complete</p>
    <section class="card">
      <p class="eyebrow">${esc(lift.name)} · Cycle ${record.cycle + 1}, Week ${record.week}</p>
      ${record.e1rm ? `
        <div class="summary-hero">
          <p class="e1 num">${record.e1rm} <small style="font-size:1rem">${u()}</small></p>
          <p class="e1-l">Estimated one-rep max</p>
          ${record.pr ? `<p style="margin-top:.7rem"><span class="tag tag-signal">Personal record</span></p>`
            : priorBest ? `<p class="small muted" style="margin-top:.6rem">Your best is ${priorBest} ${u()}.</p>` : ''}
        </div>
        <hr class="rule" />
        <div class="stat-row">
          <div class="stat"><span class="stat-label">All-out set</span><span class="stat-value num">${fmtW(record.amrapWeight)} × ${record.amrapReps}</span></div>
          <div class="stat"><span class="stat-label">Target</span><span class="stat-value num">${record.amrapTarget}+</span></div>
          <div class="stat"><span class="stat-label">Volume</span><span class="stat-value num">${Math.round(record.volume).toLocaleString()} <small>${u()}</small></span></div>
        </div>
        ${record.amrapReps < record.amrapTarget ? `<p class="small muted" style="margin-top:1rem">You came up short of ${record.amrapTarget}. That is information, not failure: if it happens again this cycle, the app will cut this lift's training max by 10% and rebuild from there.</p>` : ''}
      ` : `
        <div class="summary-hero"><p class="e1 num">${Math.round(record.volume).toLocaleString()}</p><p class="e1-l">${u()} moved · deload done</p></div>
        <p class="small muted">Nothing to prove this week. The deload is what makes the next cycle possible.</p>
      `}
    </section>

    ${cycleChanges ? `
      <section class="section">
        <h2>Cycle ${record.cycle + 1} is done</h2>
        <p class="small muted" style="margin-bottom:.75rem">New training maxes for cycle ${record.cycle + 2}:</p>
        ${cycleChanges.map((c) => `
          <div class="lift-row">
            <i class="swatch" style="background:var(--s-${c.lift})"></i>
            <div><p class="name">${esc(LIFT[c.lift].name)}</p><p class="sub">${c.missed ? 'Reset: you missed reps on an all-out set' : `Up ${fmtW(c.to - c.from)} ${u()}`}</p></div>
            <p class="val num">${fmtW(c.to)}<small>from ${fmtW(c.from)}</small></p>
          </div>`).join('')}
      </section>` : ''}

    <section class="section">
      <h2>Next up</h2>
      <div class="card">
        <p class="eyebrow">Cycle ${next.cycle + 1} · Week ${next.week.n} · Day ${next.dayIdx + 1}</p>
        <h3 style="font-size:1.5rem;margin:.3rem 0 .4rem">${esc(next.lift.name)}</h3>
        <p class="small muted">${esc(next.week.scheme)}${next.week.deload ? ' · deload' : ''}. Rest at least a day if you can.</p>
      </div>
      <div class="button-row"><a class="button button-primary" href="#/today">Back to today <span aria-hidden="true">→</span></a></div>
    </section>`;
}

/* ============================================================ 11. PROGRESS + CHART */

function chartSeries() {
  return LIFTS.map((l) => ({
    id: l.id, name: l.short,
    points: state.history
      .filter((h) => h.lift === l.id && h.e1rm)
      .sort((a, b) => a.idx - b.idx)
      .map((h) => ({ x: h.idx, y: h.e1rm, cycle: h.cycle, week: h.week, date: h.date, w: h.amrapWeight, r: h.amrapReps })),
  })).filter((s) => s.points.length);
}

/* Sized for a phone: the viewBox is close to the rendered width, so the type
   inside the SVG lands at a readable size instead of shrinking to 6px. */
const W = 380, H = 262, PAD = { t: 14, r: 96, b: 28, l: 34 };

function buildChart(series) {
  const all = series.flatMap((s) => s.points);
  const xs = [...new Set(all.map((p) => p.x))].sort((a, b) => a - b);
  let x0 = xs[0], x1 = xs[xs.length - 1];
  if (x1 === x0) { x0 -= 1; x1 += 1; }
  const ys = all.map((p) => p.y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const span = Math.max(yMax - yMin, Math.max(10, yMax * 0.08));
  const step = span > 200 ? 20 : 10;
  const lo = Math.max(0, Math.floor((yMin - span * 0.12) / step) * step);
  const hi = Math.ceil((yMax + span * 0.12) / step) * step;

  const px = (x) => PAD.l + ((x - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const py = (y) => PAD.t + (1 - (y - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const mr = xs.length > 24 ? 2.4 : xs.length > 12 ? 3.2 : 4;

  const yTicks = 4;
  const grid = Array.from({ length: yTicks + 1 }, (_, i) => {
    const v = lo + ((hi - lo) * i) / yTicks;
    return `<line x1="${PAD.l}" y1="${py(v).toFixed(1)}" x2="${W - PAD.r}" y2="${py(v).toFixed(1)}" stroke="var(--line)" stroke-width="1"></line>
            <text x="${PAD.l - 6}" y="${(py(v) + 3.5).toFixed(1)}" text-anchor="end" fill="var(--muted)" font-size="10" font-family="var(--sans)">${Math.round(v)}</text>`;
  }).join('');

  const xLabels = [];
  for (let c = Math.floor(x0 / SESSIONS_PER_CYCLE); c <= Math.floor(x1 / SESSIONS_PER_CYCLE); c += 1) {
    const at = Math.max(c * SESSIONS_PER_CYCLE, x0);
    if (at > x1) break;
    const anchor = px(at) < PAD.l + 16 ? 'start' : 'middle';
    xLabels.push(`<text x="${px(at).toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" fill="var(--muted)" font-size="10" font-family="var(--sans)">Cycle ${c + 1}</text>`);
  }

  const lines = series.map((s) => {
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ');
    const marks = s.points.map((p) => `<circle cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="${mr}" fill="var(--s-${s.id})" stroke="var(--surface)" stroke-width="1.5"></circle>`).join('');
    return `<path d="${d}" fill="none" stroke="var(--s-${s.id})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"></path>${marks}`;
  }).join('');

  // Direct labels at the line ends: a coloured mark carrying identity beside ink
  // text. This is also the contrast relief the light-mode aqua and yellow need.
  const placed = [];
  const endLabels = series
    .map((s) => ({ s, last: s.points[s.points.length - 1] }))
    .sort((a, b) => a.last.y - b.last.y)
    .map(({ s, last }) => {
      let y = Math.min(py(last.y), H - PAD.b);
      while (placed.some((q) => Math.abs(q - y) < 12)) y += 12;
      placed.push(y);
      return `
        <circle cx="${(W - PAD.r + 8).toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="var(--s-${s.id})"></circle>
        <text x="${(W - PAD.r + 16).toFixed(1)}" y="${(y + 3.5).toFixed(1)}" fill="var(--ink)" font-size="10.5" font-weight="700" font-family="var(--sans)">${esc(s.name)} ${last.y}</text>`;
    }).join('');

  const svg = `
    <svg class="chart" viewBox="0 0 ${W} ${H}" role="img"
         aria-label="Estimated one-rep max by lift across cycles. The same numbers are in the table below.">
      ${grid}${xLabels.join('')}
      <line id="crosshair" x1="0" y1="${PAD.t}" x2="0" y2="${H - PAD.b}" stroke="var(--line-strong)" stroke-width="1" opacity="0"></line>
      ${lines}${endLabels}
      <rect id="chartHit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}" fill="transparent"></rect>
    </svg>`;

  return { svg, px, py, x0, x1 };
}

function chartTable(series) {
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  return `
    <table class="data-table">
      <caption class="small muted" style="text-align:left;padding-bottom:.4rem">Estimated one-rep max (${u()}) after each all-out set.</caption>
      <thead><tr><th scope="col">Session</th>${series.map((s) => `<th scope="col">${esc(s.name)}</th>`).join('')}</tr></thead>
      <tbody>
        ${xs.map((x) => {
          const c = Math.floor(x / SESSIONS_PER_CYCLE) + 1;
          const wk = Math.floor((x % SESSIONS_PER_CYCLE) / LIFTS.length) + 1;
          return `<tr><th scope="row">C${c} · wk ${wk}</th>${series.map((s) => {
            const p = s.points.find((q) => q.x === x);
            return `<td>${p ? p.y : '—'}</td>`;
          }).join('')}</tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

function viewProgress() {
  if (!isSetUp()) return viewOnboard();
  const series = chartSeries();
  const sessions = state.history.length;
  const totalVolume = state.history.reduce((s, h) => s + h.volume, 0);
  const prs = state.history.filter((h) => h.pr).length;

  const chartBlock = series.some((s) => s.points.length > 1)
    ? `
      <div class="chart-host" id="chartHost">
        ${buildChart(series).svg}
        <div class="chart-tip" id="chartTip" hidden></div>
      </div>
      <div class="legend">${series.map((s) => `<span><i style="background:var(--s-${s.id})"></i>${esc(s.name)}</span>`).join('')}</div>
      <div class="button-row"><button class="button button-quiet" data-act="toggle-table" aria-expanded="false">Show the numbers</button></div>
      <div id="chartTable" hidden>${chartTable(series)}</div>`
    : `<div class="empty">Two all-out sets on a lift and its line shows up here.</div>`;

  return `
    <p class="kicker">Progress</p>
    <section class="card">
      <div class="stat-row">
        <div class="stat"><span class="stat-label">Sessions</span><span class="stat-value num">${sessions}</span></div>
        <div class="stat"><span class="stat-label">Cycles done</span><span class="stat-value num">${state.cycle}</span></div>
        <div class="stat"><span class="stat-label">Records</span><span class="stat-value num">${prs}</span></div>
        <div class="stat"><span class="stat-label">Total moved</span><span class="stat-value num">${Math.round(totalVolume / 1000)}k <small>${u()}</small></span></div>
      </div>
    </section>

    <section class="section">
      <h2>Estimated max over time</h2>
      <p class="small muted">Worked out from your all-out sets, so it moves when you add reps as well as weight.</p>
      ${chartBlock}
    </section>

    <section class="section">
      <h2>Best sets</h2>
      ${LIFTS.map((l) => {
        const b = bestRecord(l.id);
        return `
          <div class="lift-row">
            <i class="swatch" style="background:var(--s-${l.id})"></i>
            <div>
              <p class="name">${esc(l.name)}</p>
              <p class="sub">${b ? `${fmtW(b.amrapWeight)} ${u()} × ${b.amrapReps} · cycle ${b.cycle + 1}, week ${b.week} · ${fmtDate(b.date)}` : 'No all-out set logged yet'}</p>
            </div>
            <p class="val num">${b ? b.e1rm : '—'}<small>est. max</small></p>
          </div>`;
      }).join('')}
    </section>

    <section class="section">
      <h2>Every session</h2>
      ${state.history.length
        ? state.history.slice().reverse().map((h) => `
          <div class="log-item">
            <span class="when">${fmtDate(h.date)}</span>
            <span class="what">${esc(LIFT[h.lift].short)} · C${h.cycle + 1} wk ${h.week}${h.pr ? ' <span class="tag tag-signal">PR</span>' : ''}</span>
            <span class="res num">${h.amrapReps != null ? `${fmtW(h.amrapWeight)}×${h.amrapReps}` : 'deload'}</span>
          </div>`).join('')
        : '<div class="empty">Nothing logged yet.</div>'}
    </section>`;
}

function wireChart() {
  const host = document.getElementById('chartHost');
  if (!host) return;
  const series = chartSeries();
  const { px, py } = buildChart(series);
  const svg = host.querySelector('svg');
  const tip = document.getElementById('chartTip');
  const cross = host.querySelector('#crosshair');
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);

  const move = (evt) => {
    const box = svg.getBoundingClientRect();
    const vx = ((evt.clientX - box.left) / box.width) * W;
    let nearest = xs[0];
    for (const x of xs) if (Math.abs(px(x) - vx) < Math.abs(px(nearest) - vx)) nearest = x;

    const rows = series.map((s) => ({ s, p: s.points.find((q) => q.x === nearest) })).filter((r) => r.p);
    if (!rows.length) return;
    const c = Math.floor(nearest / SESSIONS_PER_CYCLE) + 1;
    const wk = Math.floor((nearest % SESSIONS_PER_CYCLE) / LIFTS.length) + 1;
    tip.hidden = false;
    tip.innerHTML = `<p class="tt-h">Cycle ${c} · week ${wk}</p>${rows.map((r) => `
      <p class="tt-r"><span style="display:flex;align-items:center;gap:.4rem"><i style="background:var(--s-${r.s.id})"></i>${esc(r.s.name)}</span>
      <span class="num">${r.p.y} ${u()}${r.p.r ? ` <span class="muted">(${fmtW(r.p.w)}×${r.p.r})</span>` : ''}</span></p>`).join('')}`;

    const left = (px(nearest) / W) * box.width;
    tip.style.left = `${Math.min(Math.max(left + 12, 4), box.width - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(4, (py(rows[0].p.y) / H) * box.height - 12)}px`;
    cross.setAttribute('x1', px(nearest)); cross.setAttribute('x2', px(nearest));
    cross.setAttribute('opacity', '1');
  };
  const leave = () => { tip.hidden = true; cross.setAttribute('opacity', '0'); };

  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', leave);
}

/* ============================================================ 12. LIFTS */

function viewLifts() {
  if (!isSetUp()) return viewOnboard();
  return `
    <p class="kicker">Your lifts</p>
    <p class="small muted" style="margin-bottom:1.25rem">Every percentage in the program comes off the training max, which is deliberately lower than what you can actually lift. That is the whole trick: you always have room to move.</p>

    ${LIFTS.map((l) => {
      const tm = state.tms[l.id];
      const next = roundLoad(tm + increment(l.id), state);
      const best = bestRecord(l.id);
      return `
        <section class="card" style="margin-bottom:.75rem">
          <div class="lift-row" style="border:0;padding-top:0">
            <i class="swatch" style="background:var(--s-${l.id})"></i>
            <div><p class="name">${esc(l.name)}</p><p class="sub">${esc(l.cue)}</p></div>
            <p class="val num">${fmtW(tm)}<small>training max</small></p>
          </div>
          <table class="data-table">
            <thead><tr><th scope="col">Week</th><th scope="col">Set 1</th><th scope="col">Set 2</th><th scope="col">Top set</th></tr></thead>
            <tbody>
              ${WEEKS.map((w) => `
                <tr>
                  <th scope="row">${w.deload ? 'Deload' : `Week ${w.n}`}</th>
                  ${w.sets.map((s) => `<td>${fmtW(roundLoad(tm * s.pct, state))} × ${s.reps}${s.amrap ? '+' : ''}</td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
          <div class="stat-row" style="margin-top:1rem">
            <div class="stat"><span class="stat-label">Next cycle</span><span class="stat-value num">${fmtW(next)}</span></div>
            <div class="stat"><span class="stat-label">Best est. max</span><span class="stat-value num">${best ? best.e1rm : '—'}</span></div>
          </div>
          <div class="button-row"><button class="button button-quiet" data-act="edit-tm" data-lift="${l.id}">Adjust training max</button></div>
        </section>`;
    }).join('')}

    <details class="explainer" open>
      <summary>How the numbers move</summary>
      <div class="body">
        <p>Finish a cycle and the upper-body lifts go up ${fmtW(UNITS[state.units].upInc)} ${u()}, the lower-body lifts ${fmtW(UNITS[state.units].lowInc)} ${u()}. That is small on purpose. Over a year it is a lot.</p>
        <p>Miss the prescribed reps on an all-out set and that lift drops back to 90% of its training max at the end of the cycle, and you climb again from there. Stalling is part of the design, not a sign you are doing it wrong.</p>
      </div>
    </details>`;
}

/* ============================================================ 13. SETTINGS */

function viewSettings() {
  const sec = (n) => `${Math.round(n / 60)}`;
  return `
    <p class="kicker">Settings</p>

    <section class="card">
      <div class="field">
        <label>Units</label>
        <div class="seg" data-seg="units">
          ${['lb', 'kg'].map((x) => `<button type="button" data-val="${x}" aria-pressed="${state.units === x}">${x}</button>`).join('')}
        </div>
        <p class="hint">Switching converts your training maxes and rounds them to the nearest ${state.units === 'lb' ? '2.5 kg' : '5 lb'}.</p>
      </div>
      <div class="field">
        <label for="barW">Bar weight (${u()})</label>
        <input id="barW" type="number" inputmode="decimal" step="0.5" value="${state.bar}" data-set="bar" />
      </div>
      <div class="field">
        <label>Training days a week</label>
        <div class="seg" data-seg="daysPerWeek">
          ${[2, 3, 4].map((x) => `<button type="button" data-val="${x}" aria-pressed="${state.daysPerWeek === x}">${x} days</button>`).join('')}
        </div>
        <p class="hint">The order of sessions never changes; this only sets how long a cycle takes on the calendar.</p>
      </div>
    </section>

    <section class="section">
      <h2>Assistance</h2>
      <div class="choices">
        ${Object.entries(TEMPLATES).map(([k, t]) => `
          <button type="button" class="choice" data-template="${k}" aria-pressed="${state.template === k}">
            <strong>${esc(t.name)}</strong><span>${esc(t.blurb)}</span>
          </button>`).join('')}
      </div>
    </section>

    <section class="section">
      <h2>In the gym</h2>
      <div class="card">
        <div class="field">
          <label for="restMain">Rest between main sets (minutes)</label>
          <input id="restMain" type="number" inputmode="numeric" min="1" max="10" value="${sec(state.restMain)}" data-set="restMain" data-scale="60" />
        </div>
        <div class="field">
          <label for="restAssist">Rest between assistance sets (minutes)</label>
          <input id="restAssist" type="number" inputmode="numeric" min="0" max="5" step="0.5" value="${state.restAssist / 60}" data-set="restAssist" data-scale="60" />
        </div>
        <div class="field">
          <label>Warm-up sets</label>
          <div class="seg" data-seg="warmups">
            <button type="button" data-val="true" aria-pressed="${state.warmups}">Show</button>
            <button type="button" data-val="false" aria-pressed="${!state.warmups}">Hide</button>
          </div>
        </div>
        <div class="field">
          <label>Timer sound</label>
          <div class="seg" data-seg="sound">
            <button type="button" data-val="true" aria-pressed="${state.sound}">On</button>
            <button type="button" data-val="false" aria-pressed="${!state.sound}">Off</button>
          </div>
        </div>
        <div class="field" style="margin-bottom:0">
          <label>Keep the screen awake mid-session</label>
          <div class="seg" data-seg="keepAwake">
            <button type="button" data-val="true" aria-pressed="${state.keepAwake}">On</button>
            <button type="button" data-val="false" aria-pressed="${!state.keepAwake}">Off</button>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <h2>Your data</h2>
      <p class="small muted">Everything is stored in this browser and never sent anywhere. Clearing site data wipes it, so export before you switch phones.</p>
      <div class="button-row two">
        <button class="button button-quiet" data-act="export">Export a backup</button>
        <button class="button button-quiet" data-act="import">Restore a backup</button>
      </div>
      <div class="button-row">
        <button class="button button-quiet" data-act="reset">Start over from scratch</button>
      </div>
      <input type="file" id="importFile" accept="application/json" hidden />
    </section>

    <details class="explainer">
      <summary>About this program</summary>
      <div class="body">
        <p>This follows Jim Wendler's 5/3/1: four main lifts, a four-week wave, percentages taken off a training max set at ${Math.round(state.tmPct * 100)}% of your real one-rep max, and a small jump at the end of every cycle.</p>
        <p>It is an unofficial tool, not affiliated with Jim Wendler or 5/3/1. If you want the reasoning behind the method rather than just the numbers, the book is worth owning.</p>
        <p>Lift within your ability, warm up properly, and get a coach's eye on your form when you can. Nothing here knows anything about your body.</p>
      </div>
    </details>`;
}

/* ============================================================ 14. ONBOARDING */

const draft = { units: 'lb', tmPct: 0.9, entries: {}, step: 0, template: 'triumvirate', daysPerWeek: 4 };

function viewOnboard() {
  const s = draft.step;
  const dots = `<div class="steps">${[0, 1, 2].map((i) => `<i class="${i <= s ? 'on' : ''}"></i>`).join('')}</div>`;

  if (s === 0) return `
    <section class="onboard-hero">
      <p class="kicker">A twelve-week start</p>
      <h1>Four lifts.<br />Four weeks.<br />Repeat, heavier.</h1>
      <p class="muted" style="margin-bottom:1.5rem">This walks you through Jim Wendler's 5/3/1 the way a couch-to-5K plan walks you through running: it tells you what to lift today, how many plates go on the bar, when to rest, and when to add weight. You supply the effort.</p>
    </section>
    ${dots}
    <section class="card">
      <div class="field">
        <label>Which units do you lift in?</label>
        <div class="seg" data-seg="draft-units">
          ${['lb', 'kg'].map((x) => `<button type="button" data-val="${x}" aria-pressed="${draft.units === x}">${x === 'lb' ? 'Pounds' : 'Kilos'}</button>`).join('')}
        </div>
      </div>
      <div class="field" style="margin-bottom:0">
        <label>How hard do you want to start?</label>
        <div class="choices">
          <button type="button" class="choice" data-tmpct="0.85" aria-pressed="${draft.tmPct === 0.85}">
            <strong>Conservative — 85%</strong><span>New to barbells, coming back from a layoff, or unsure of your maxes. Start here; you will not regret it.</span>
          </button>
          <button type="button" class="choice" data-tmpct="0.9" aria-pressed="${draft.tmPct === 0.9}">
            <strong>Standard — 90%</strong><span>Wendler's default. You have trained these lifts before and know roughly what you can do.</span>
          </button>
        </div>
      </div>
      <div class="button-row"><button class="button button-primary" data-act="step" data-to="1">Next <span aria-hidden="true">→</span></button></div>
    </section>`;

  if (s === 1) {
    const uu = UNITS[draft.units];
    return `
      <p class="kicker">Step 2 · Your numbers</p>
      ${dots}
      <h2 style="font-size:1.6rem;margin-bottom:.5rem">What can you lift now?</h2>
      <p class="small muted" style="margin-bottom:1rem">Give a set you have actually done: weight and reps. If you know your one-rep max, put it in with 1 rep. Guess low if you are guessing: the first cycle is supposed to feel easy.</p>
      <section class="card">
        ${LIFTS.map((l) => {
          const e = draft.entries[l.id] || {};
          return `
            <div class="lift-input">
              <h4>${esc(l.name)}</h4>
              <div class="inline-fields">
                <div class="field" style="margin:0">
                  <label for="w-${l.id}">Weight (${uu.label})</label>
                  <input id="w-${l.id}" type="number" inputmode="decimal" step="0.5" min="0" placeholder="${l.body === 'lower' ? uu.bar * 2 : uu.bar}" value="${e.weight ?? ''}" data-entry="${l.id}" data-part="weight" />
                </div>
                <div class="field" style="margin:0">
                  <label for="r-${l.id}">for how many reps</label>
                  <input id="r-${l.id}" type="number" inputmode="numeric" min="1" max="20" placeholder="5" value="${e.reps ?? ''}" data-entry="${l.id}" data-part="reps" />
                </div>
              </div>
              <p class="tm-readout" id="tm-${l.id}">${draftTmText(l.id)}</p>
            </div>`;
        }).join('')}
      </section>
      <div class="button-row two">
        <button class="button button-quiet" data-act="step" data-to="0">Back</button>
        <button class="button button-primary" data-act="step" data-to="2">Next <span aria-hidden="true">→</span></button>
      </div>`;
  }

  return `
    <p class="kicker">Step 3 · How you train</p>
    ${dots}
    <h2 style="font-size:1.6rem;margin-bottom:.5rem">Pick a shape for the week</h2>
    <section class="card">
      <div class="field">
        <label>Days in the gym each week</label>
        <div class="seg" data-seg="draft-days">
          ${[2, 3, 4].map((x) => `<button type="button" data-val="${x}" aria-pressed="${draft.daysPerWeek === x}">${x} days</button>`).join('')}
        </div>
        <p class="hint">Four is the classic layout, one lift a day. Fewer days just means a cycle takes longer. The order never changes.</p>
      </div>
      <div class="field" style="margin-bottom:0">
        <label>Work beyond the main lift</label>
        <div class="choices">
          ${Object.entries(TEMPLATES).map(([k, t]) => `
            <button type="button" class="choice" data-draft-template="${k}" aria-pressed="${draft.template === k}">
              <strong>${esc(t.name)}</strong><span>${esc(t.blurb)}</span>
            </button>`).join('')}
        </div>
      </div>
    </section>
    <div class="button-row two">
      <button class="button button-quiet" data-act="step" data-to="1">Back</button>
      <button class="button button-primary" data-act="begin">Start cycle 1 <span aria-hidden="true">→</span></button>
    </div>`;
}

function draftTm(liftId) {
  const e = draft.entries[liftId];
  if (!e || !e.weight) return null;
  const reps = Math.min(Math.max(Number(e.reps) || 1, 1), 20);
  const max = e1rm(Number(e.weight), reps);
  const inc = UNITS[draft.units].round;
  return Math.max(UNITS[draft.units].bar, Math.round((max * draft.tmPct) / inc) * inc);
}

function draftTmText(liftId) {
  const tm = draftTm(liftId);
  if (!tm) return 'Training max: fill the two boxes above';
  const est = e1rm(Number(draft.entries[liftId].weight), Number(draft.entries[liftId].reps) || 1);
  return `Estimated max ${est} · training max <b>${fmtW(tm)} ${UNITS[draft.units].label}</b>`;
}

function beginProgram() {
  const missing = LIFTS.filter((l) => !draftTm(l.id));
  if (missing.length) {
    say('Fill in every lift first.');
    alert(`Add a weight for: ${missing.map((l) => l.name).join(', ')}.\n\nIf you have never done one of these, put in the empty bar for a set of 5 and start there.`);
    return;
  }
  const uu = UNITS[draft.units];
  state = {
    ...DEFAULTS(),
    units: draft.units, bar: uu.bar, tmPct: draft.tmPct,
    template: draft.template, daysPerWeek: draft.daysPerWeek,
    theme: state.theme,
    tms: Object.fromEntries(LIFTS.map((l) => [l.id, draftTm(l.id)])),
    started: new Date().toISOString(),
  };
  state.tmLog = [{ cycle: 1, tms: { ...state.tms } }];
  save();
  location.hash = '#/today';
  route();
}

/* ============================================================ 15. PREVIEW */

function viewPreview() {
  if (!isSetUp()) return viewOnboard();
  const pos = currentPosition();
  const session = buildSession(pos);
  return `
    <p class="kicker">The full session</p>
    ${sessionMarkup(session, { done: {}, reps: {} }, true)}
    <div class="button-row two">
      <a class="button button-quiet" href="#/today">Back</a>
      <a class="button button-primary" href="#/session">Start it <span aria-hidden="true">→</span></a>
    </div>`;
}

/* ============================================================ 16. ROUTER */

const ROUTES = {
  '#/today':    { fn: viewToday,    tab: 'today' },
  '#/progress': { fn: viewProgress, tab: 'progress' },
  '#/lifts':    { fn: viewLifts,    tab: 'lifts' },
  '#/settings': { fn: viewSettings, tab: 'settings' },
  '#/preview':  { fn: viewPreview,  tab: 'today' },
  '#/session':  { fn: viewSession,  tab: undefined },
  '#/done':     { fn: viewSummary,  tab: 'today' },
};

function route() {
  const hash = location.hash || '#/today';
  const r = ROUTES[hash] || ROUTES['#/today'];
  if (hash !== '#/session') { timer.stop(); keepAwake(false); }
  let html;
  try {
    html = r.fn();
  } catch (err) {
    console.error('531: view failed', err);
    render(recoveryMarkup(err), { tab: undefined });
    return;
  }
  if (html === undefined) return; // the view redirected
  render(html, { tab: isSetUp() ? r.tab : undefined });
  if (hash === '#/progress') {
    try { wireChart(); } catch (err) { console.error('531: chart failed', err); }
  }
  if (hash === '#/session' && timer.active) timer.paint();
}

window.addEventListener('hashchange', route);

/* Shown instead of a blank page if a view ever throws. The export button matters
   here: this app is the only copy of someone's training log. */
function recoveryMarkup(err) {
  return `
    <p class="kicker">Something went wrong</p>
    <section class="card">
      <h2 style="font-size:1.5rem;margin-bottom:.5rem">This screen failed to draw</h2>
      <p class="small muted">Your training log is still saved. Export it before you do anything else, then try going back to today.</p>
      <p class="small muted" style="margin-top:.75rem;font-family:var(--mono)">${esc(err && err.message ? err.message : String(err))}</p>
      <div class="button-row two">
        <button class="button button-quiet" data-act="export">Export a backup</button>
        <a class="button button-primary" href="#/today">Back to today</a>
      </div>
    </section>`;
}

/* ============================================================ 17. EVENTS */

document.addEventListener('click', (e) => {
  const setBtn = e.target.closest('[data-set]');
  if (setBtn && location.hash === '#/session') { toggleSet(setBtn.dataset.set); return; }

  const seg = e.target.closest('.seg button');
  if (seg) { handleSeg(seg); return; }

  const tmpl = e.target.closest('[data-template]');
  if (tmpl) { state.template = tmpl.dataset.template; save(); route(); return; }

  const dTmpl = e.target.closest('[data-draft-template]');
  if (dTmpl) { draft.template = dTmpl.dataset.draftTemplate; route(); return; }

  const tmPct = e.target.closest('[data-tmpct]');
  if (tmPct) { draft.tmPct = Number(tmPct.dataset.tmpct); route(); return; }

  const act = e.target.closest('[data-act]');
  if (!act) return;
  const actions = {
    start: () => { location.hash = '#/session'; },
    preview: () => { location.hash = '#/preview'; },
    skip: skipDay,
    quit: leaveSession,
    finish: confirmFinish,
    step: () => { draft.step = Number(act.dataset.to); route(); },
    begin: beginProgram,
    'timer-add': () => timer.add(30),
    'timer-skip': () => timer.stop(),
    'toggle-table': () => {
      const t = document.getElementById('chartTable');
      const open = t.hidden;
      t.hidden = !open;
      act.setAttribute('aria-expanded', String(open));
      act.textContent = open ? 'Hide the numbers' : 'Show the numbers';
    },
    'edit-tm': () => editTm(act.dataset.lift),
    export: exportData,
    import: () => document.getElementById('importFile').click(),
    reset: resetAll,
  };
  if (actions[act.dataset.act]) { e.preventDefault(); actions[act.dataset.act](); }
});

document.addEventListener('input', (e) => {
  const entry = e.target.closest('[data-entry]');
  if (entry) {
    const id = entry.dataset.entry;
    draft.entries[id] = { ...draft.entries[id], [entry.dataset.part]: e.target.value };
    const out = document.getElementById(`tm-${id}`);
    if (out) out.innerHTML = draftTmText(id);
    return;
  }
  const setting = e.target.closest('input[data-set]');
  if (setting) {
    const scale = Number(setting.dataset.scale || 1);
    const val = Number(e.target.value);
    if (Number.isFinite(val) && val >= 0) { state[setting.dataset.set] = val * scale; save(); }
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'importFile' && e.target.files[0]) importData(e.target.files[0]);
});

function handleSeg(btn) {
  const group = btn.closest('.seg').dataset.seg;
  const val = btn.dataset.val;
  if (group === 'draft-units') { draft.units = val; route(); return; }
  if (group === 'draft-days') { draft.daysPerWeek = Number(val); route(); return; }
  if (group === 'units') { switchUnits(val); return; }
  if (group === 'daysPerWeek') { state.daysPerWeek = Number(val); save(); route(); return; }
  if (['warmups', 'sound', 'keepAwake'].includes(group)) { state[group] = val === 'true'; save(); route(); }
}

function switchUnits(next) {
  if (next === state.units) return;
  const factor = next === 'kg' ? 0.45359237 : 2.20462262;
  const uu = UNITS[next];
  state.bar = uu.bar;
  const prev = state.units;
  state.units = next;
  for (const l of LIFTS) state.tms[l.id] = roundLoad(state.tms[l.id] * factor, state);
  state.tmLog.forEach((row) => {
    for (const l of LIFTS) if (row.tms[l.id]) row.tms[l.id] = roundLoad(row.tms[l.id] * factor, state);
  });
  // Past sessions were recorded in the old units; convert them so the charts stay honest.
  state.history.forEach((h) => {
    if (h.tm) h.tm = roundLoad(h.tm * factor, state);
    if (h.amrapWeight) h.amrapWeight = roundLoad(h.amrapWeight * factor, state);
    if (h.e1rm) h.e1rm = Math.round(h.e1rm * factor);
    if (h.volume) h.volume = Math.round(h.volume * factor);
  });
  save();
  say(`Switched from ${prev} to ${next}.`);
  route();
}

function skipDay() {
  if (!confirm('Skip this session without logging it? It will not count towards the cycle, and the training max still goes up at the end.')) return;
  const next = nextPosition(currentPosition());
  if (next.cycle !== state.cycle) rollCycle(state.cycle);
  state.cycle = next.cycle; state.weekIdx = next.weekIdx; state.dayIdx = next.dayIdx;
  state.active = null;
  save(); route();
}

function leaveSession() {
  location.hash = '#/today';
  say('Session paused. Your checked sets are saved.');
}

function confirmFinish() {
  const total = liveSession.sets.length;
  const done = liveSession.sets.filter((s) => state.active.done[s.key]).length;
  const amrap = liveSession.sets.find((s) => s.amrap);
  if (amrap && !state.active.done[amrap.key]) {
    if (!confirm('You have not logged the all-out set yet. That set is what drives the whole program. Finish anyway?')) return;
  }
  if (done < total && !confirm(`${total - done} sets are still unchecked. Finish the session?`)) return;
  timer.stop(); keepAwake(false);
  lastResult = finishSession(liveSession, state.active);
  location.hash = '#/done';
  if (lastResult.record.pr) { beep(880, 0.12); setTimeout(() => beep(1180, 0.25), 130); }
}

function editTm(liftId) {
  const cur = state.tms[liftId];
  const raw = prompt(`Training max for ${LIFT[liftId].name} (${u()}).\n\nThis is about ${Math.round(state.tmPct * 100)}% of a true one-rep max, not the most you can lift.`, String(cur));
  if (raw === null) return;
  const val = Number(raw);
  if (!Number.isFinite(val) || val <= 0) { alert('That is not a weight.'); return; }
  state.tms[liftId] = roundLoad(val, state);
  save(); route();
}

/* ============================================================ 18. DATA */

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `531-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed || typeof parsed !== 'object' || !parsed.tms) throw new Error('not a 531 backup');
      if (!confirm('Replace everything currently in the app with this backup?')) return;
      state = { ...DEFAULTS(), ...parsed };
      save(); location.hash = '#/today'; route();
      say('Backup restored.');
    } catch (err) {
      alert(`That file does not look like a 531 backup.\n\n${err.message}`);
    }
  };
  reader.readAsText(file);
}

function resetAll() {
  if (!confirm('Delete your training maxes and your whole session history? This cannot be undone. Export a backup first if you might want it.')) return;
  if (!confirm('Really start over?')) return;
  const theme = state.theme;
  state = { ...DEFAULTS(), theme };
  draft.step = 0; draft.entries = {};
  save(); location.hash = '#/today'; route();
}

/* ============================================================ 19. THEME + BOOT */

function applyTheme() {
  const root = document.documentElement;
  if (state.theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', state.theme);
  const glyph = document.getElementById('themeGlyph');
  if (glyph) glyph.textContent = { auto: '◐', light: '☀', dark: '☾' }[state.theme];
}

document.getElementById('themeToggle').addEventListener('click', () => {
  state.theme = { auto: 'light', light: 'dark', dark: 'auto' }[state.theme];
  save(); applyTheme();
  say(`Theme: ${state.theme}.`);
});

window.addEventListener('beforeunload', () => { if (state.active) save(); });

applyTheme();
document.getElementById('app').hidden = false;
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
  });
}
