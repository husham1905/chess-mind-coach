import { Chess } from '../vendor/chess.js';
import { Board } from './board.js';
import { Engine, formatScore, winPct } from './engine.js';
import { analyze, imbalances, opp, NAME, COLOR_NAME, pieceLabel } from './analysis.js';
import { reviewMove, explainOpponentMove, CLASSES, pvToSan, numberedLine, uciToMove, winFor } from './coach.js';
import { GAMES, pgnToSans } from './games.js';
import { LEARN_HTML } from './learn.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ENGINE_PATH = 'vendor/stockfish/stockfish-19-lite-single.js';
const LIVE = { depth: 14, multipv: 3 };

// ---------- engines ----------
let analyst = null;
let opponent = null;
try {
  analyst = new Engine(ENGINE_PATH);
  opponent = new Engine(ENGINE_PATH);
} catch (e) {
  console.error(e);
}

// ---------- state ----------
const state = {
  tab: 'play',
  orientation: 'w',
  // play
  game: new Chess(),
  userColor: 'w',
  skill: 3,
  reviews: [], // per ply: review object (user moves) or {opponent:true,...}
  evals: [], // White-POV score after each ply
  thinking: false,
  gameId: 0,
  hintStep: 0,
  // study
  study: null, // { def, sans, ply, chesses }
  guess: { on: false, color: 'w', tried: 0, found: 0, feedback: null },
  autoplay: null,
  // display
  live: null,
  liveFen: null,
};

const OVERLAYS = [
  { id: 'control', label: 'Square control', on: true, legend: [['sw-mine', 'You control more'], ['sw-theirs', 'Opponent controls more'], ['sw-contest', 'Contested (equal)']], help: 'Numbers show your attackers : opponent attackers on each square.' },
  { id: 'safety', label: 'Piece safety', on: true, legend: [['ring-danger', 'Hanging (free to take)'], ['ring-warn', 'Loses material if taken'], ['ring-loose', 'Undefended (loose)'], ['ring-target', 'Enemy piece you can win']] },
  { id: 'threats', label: "Opponent's threats", on: true, legend: [['ar-threat', 'What they threaten if you ignore it']] },
  { id: 'chances', label: 'Your chances', on: false, legend: [['ar-opp', 'Your checks, captures and threats']] },
  { id: 'pins', label: 'Pins & skewers', on: false, legend: [['ar-pin', 'Pin / skewer line'], ['ring-pinned', 'Pinned piece']] },
  { id: 'king', label: 'King danger', on: false, legend: [['zn-bad', 'Your king zone under fire'], ['zn-good', 'Enemy king zone you hit']] },
  { id: 'outposts', label: 'Outposts & holes', on: false, legend: [['mk-outpost', 'Your outpost (pawn-protected, can\'t be chased)'], ['mk-hole', 'Hole in your camp the enemy can use']] },
  { id: 'best', label: 'Engine best move', on: false, legend: [['ar-best', 'Engine\'s top choice']] },
];
const ovState = Object.fromEntries(OVERLAYS.map((o) => [o.id, o.on]));

// ---------- board ----------
const board = new Board($('board'), {
  canDrag: (sq) => {
    const c = currentChess();
    const p = c.get(sq);
    return !!p && p.color === c.turn() && canUserMove();
  },
  legalTargets: (sq) => {
    if (!canUserMove()) return [];
    return currentChess().moves({ square: sq, verbose: true }).map((m) => m.to);
  },
  onMove: (from, to, promotion) => onUserMove(from, to, promotion),
  onHover: (sq) => showHover(sq),
});

function currentChess() {
  if (state.tab === 'study' && state.study) return state.study.chesses[state.study.ply];
  return state.game;
}

function perspective() {
  if (state.tab === 'play') return state.userColor;
  return state.orientation;
}

function canUserMove() {
  if (state.tab === 'play') {
    const g = state.game;
    return !g.isGameOver() && !state.thinking && g.turn() === state.userColor;
  }
  if (state.tab === 'study' && state.study && state.guess.on) {
    const c = currentChess();
    return state.study.ply < state.study.sans.length && c.turn() === state.guess.color && !state.guess.feedback;
  }
  return false;
}

// ---------- rendering the position ----------
let analysisCache = { fen: null, a: null };
function positionAnalysis(c) {
  if (analysisCache.fen !== c.fen()) analysisCache = { fen: c.fen(), a: analyze(c) };
  return analysisCache.a;
}

function lastMoveOf(c) {
  const h = c.history({ verbose: true });
  const m = h[h.length - 1];
  return m ? { from: m.from, to: m.to } : null;
}

function refresh() {
  const c = currentChess();
  board.setPosition(c, { lastMove: state.tab === 'study' ? studyLastMove() : lastMoveOf(c) });
  updateOverlays();
  startLive();
  if (state.tab === 'play') renderPlayPanel();
  else if (state.tab === 'study') renderStudyPanel();
}

function studyLastMove() {
  const s = state.study;
  if (!s || s.ply === 0) return null;
  const m = s.moves[s.ply - 1];
  return { from: m.from, to: m.to };
}

function heatColor(mine, theirs) {
  const d = mine - theirs;
  if (!mine && !theirs) return null;
  const a = Math.min(Math.abs(d), 3) / 3;
  if (d > 0) return `rgba(46,160,90,${0.18 + a * 0.4})`;
  if (d < 0) return `rgba(220,60,60,${0.18 + a * 0.4})`;
  return 'rgba(230,170,40,0.28)';
}

function updateOverlays() {
  const c = currentChess();
  const a = positionAnalysis(c);
  const me = perspective();
  const them = opp(me);
  const o = { heat: {}, rings: {}, arrows: [], lines: [], marks: {}, zone: {} };

  if (ovState.control) {
    for (const [sq, v] of Object.entries(a.control)) {
      const mine = v[me].length;
      const theirs = v[them].length;
      const color = heatColor(mine, theirs);
      if (color) o.heat[sq] = { color, label: `${mine}:${theirs}` };
    }
  }
  if (ovState.safety) {
    for (const p of a.safety) {
      if (p.color === me) {
        if (p.status === 'hanging') o.rings[p.sq] = 'danger';
        else if (p.status === 'losing') o.rings[p.sq] = 'warn';
        else if (p.status === 'loose' && p.sq[1] !== (me === 'w' ? '1' : '8')) o.rings[p.sq] = 'loose';
      } else if (p.status === 'hanging' || p.status === 'losing') o.rings[p.sq] = 'target';
    }
  }
  // threats: forcing moves owned by `them`; chances: owned by `me`
  const owned = (color) => (c.turn() === color ? a.opportunities : a.threats);
  if (ovState.threats && !c.isGameOver()) {
    for (const t of owned(them).filter((t) => t.kind !== 'promote').slice(0, 4)) o.arrows.push({ from: t.from, to: t.to, cls: 'threat' });
  }
  if (ovState.chances && !c.isGameOver()) {
    for (const t of owned(me).slice(0, 5)) o.arrows.push({ from: t.from, to: t.to, cls: 'opp' });
  }
  if (ovState.pins) {
    for (const p of a.pins) {
      o.lines.push({ from: p.by, to: p.behind, cls: 'pin' });
      o.rings[p.piece] = 'pinned';
    }
  }
  if (ovState.king) {
    for (const s of a.king[me]?.attackedSquares || []) o.zone[s] = 'bad';
    for (const s of a.king[them]?.attackedSquares || []) o.zone[s] = 'good';
  }
  if (ovState.outposts) {
    for (const s of a.outposts[me]) o.marks[s] = 'outpost';
    for (const s of a.outposts[them]) o.marks[s] = 'hole';
  }
  if (ovState.best && state.live && state.live.fen === c.fen() && state.live.lines[0]) {
    const u = state.live.lines[0].pv[0];
    if (u) o.arrows.push({ from: u.slice(0, 2), to: u.slice(2, 4), cls: 'best' });
  }
  if (state.hintArrow && state.tab === 'play') o.arrows.push({ ...state.hintArrow, cls: 'hint' });
  if (state.hintSquare && state.tab === 'play') o.marks[state.hintSquare] = 'hint';
  if (state.guess.feedback && state.guess.feedback.master) o.arrows.push({ ...state.guess.feedback.master, cls: 'master' });
  board.setOverlays(o);
}

function renderToggles() {
  $('toggles').innerHTML = OVERLAYS.map(
    (o) => `<label class="toggle ${ovState[o.id] ? 'on' : ''}"><input type="checkbox" data-ov="${o.id}" ${ovState[o.id] ? 'checked' : ''}/> ${o.label}</label>`,
  ).join('') + `<button class="toggle legend-btn" type="button">ⓘ Key</button>`;
  const active = OVERLAYS.filter((o) => ovState[o.id]);
  $('legend').innerHTML = active.length
    ? active.map((o) => o.legend.map(([cls, t]) => `<span class="lg"><i class="${cls}"></i>${t}</span>`).join('') + (o.help ? `<span class="lg muted">${o.help}</span>` : '')).join('')
    : '<span class="muted small">All layers off: the plain board.</span>';
}
$('toggles').addEventListener('click', (e) => {
  if (e.target.closest('.legend-btn')) document.body.classList.toggle('show-legend');
});
$('toggles').addEventListener('change', (e) => {
  const id = e.target.dataset.ov;
  if (!id) return;
  ovState[id] = e.target.checked;
  try { localStorage.setItem('ov', JSON.stringify(ovState)); } catch {}
  renderToggles();
  updateOverlays();
});
try {
  const saved = JSON.parse(localStorage.getItem('ov') || 'null');
  if (saved) Object.assign(ovState, saved);
} catch {}

function showHover(sq) {
  const el = $('hover-info');
  if (!sq) {
    el.innerHTML = matchMedia('(hover: none)').matches ? 'Tap any square to see who controls it.' : 'Hover any square to see who controls it.';
    return;
  }
  const c = currentChess();
  const a = positionAnalysis(c);
  const me = perspective();
  const them = opp(me);
  const v = a.control[sq];
  const list = (sqs) => sqs.map((s) => { const p = c.get(s); return `${p.type === 'p' ? '' : p.type.toUpperCase()}${s}`; }).join(', ') || 'none';
  const piece = c.get(sq);
  let txt = `<b>${sq}</b> · You (${COLOR_NAME[me]}) hit it ${v[me].length}× <span class="muted">(${list(v[me])})</span> · Opponent ${v[them].length}× <span class="muted">(${list(v[them])})</span>`;
  if (piece) {
    const s = a.safety.find((p) => p.sq === sq);
    if (s) {
      const word = { hanging: 'HANGING: attacked and undefended', losing: 'in danger: capturing it wins material', attacked: 'attacked but adequately defended', loose: 'undefended (loose)', safe: 'safe' }[s.status];
      txt += ` · ${COLOR_NAME[piece.color]} ${NAME[piece.type]}: <b>${word}</b>`;
    } else txt += ` · ${COLOR_NAME[piece.color]} king`;
  } else {
    const d = v[me].length - v[them].length;
    txt += d > 0 ? ' · <b>your square</b>: your pieces can land here safely' : d < 0 ? ' · <b>enemy square</b>: a piece landing here can be taken' : v[me].length ? ' · <b>contested</b>' : '';
  }
  el.innerHTML = txt;
}

// ---------- live engine ----------
function setEvalBar(score, fen) {
  const pct = winPct(score);
  $('evalbar-fill').style.height = `${pct}%`;
  $('evalbar-text').textContent = formatScore(score);
  $('evalbar').classList.toggle('flipped', state.orientation === 'b');
}

function startLive() {
  const c = currentChess();
  const fen = c.fen();
  state.liveFen = fen;
  if (c.isGameOver()) {
    if (c.isCheckmate()) {
      $('evalbar-fill').style.height = c.turn() === 'w' ? '0%' : '100%';
      $('evalbar-text').textContent = '#';
    } else setEvalBar({ cp: 0 });
    $('engine-lines').innerHTML = `<span class="muted">${gameOverText(c)}</span>`;
    return;
  }
  if (!analyst || !$('engine-on').checked) {
    $('engine-lines').innerHTML = '<span class="muted">Live analysis is off.</span>';
    return;
  }
  analyst
    .analyze(fen, { ...LIVE, interruptible: true, onInfo: (r) => fen === state.liveFen && showLive(r) })
    .then((r) => r && fen === state.liveFen && showLive(r));
}

function showLive(r) {
  if (!r.lines.length) return;
  const prevBest = state.live && state.live.fen === r.fen && state.live.lines[0] && state.live.lines[0].pv[0];
  state.live = r;
  setEvalBar(r.lines[0].score, r.fen);
  $('engine-lines').innerHTML =
    r.lines
      .map((l) => {
        const sans = pvToSan(r.fen, l.pv, 8);
        return `<div class="eline"><span class="score ${scoreCls(l.score)}">${formatScore(l.score)}</span> <span>${esc(numberedLine(r.fen, sans))}</span></div>`;
      })
      .join('') + `<div class="muted small">depth ${r.depth}${r.complete ? '' : '…'}</div>`;
  if (ovState.best && r.lines[0].pv[0] !== prevBest) updateOverlays();
}

const scoreCls = (s) => (s.mate != null ? (s.mate > 0 ? 'pos' : 'neg') : s.cp > 30 ? 'pos' : s.cp < -30 ? 'neg' : '');

function gameOverText(c) {
  if (c.isCheckmate()) return `Checkmate. ${COLOR_NAME[opp(c.turn())]} wins.`;
  if (c.isStalemate()) return 'Stalemate: draw.';
  if (c.isThreefoldRepetition()) return 'Draw by repetition.';
  if (c.isInsufficientMaterial()) return 'Draw: insufficient material.';
  if (c.isDraw()) return 'Draw (50-move rule).';
  return 'Game over.';
}

// ---------- PLAY MODE ----------
function newGame() {
  const pick = $('play-color').value;
  state.userColor = pick === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : pick;
  state.orientation = state.userColor;
  board.setOrientation(state.orientation);
  state.game = new Chess();
  state.reviews = [];
  state.evals = [];
  state.thinking = false;
  state.gameId++;
  clearHint();
  refresh();
  if (state.userColor === 'b') computerMove();
}

function clearHint() {
  state.hintStep = 0;
  state.hintArrow = null;
  state.hintSquare = null;
}

function onUserMove(from, to, promotion) {
  if (state.tab === 'study') return onGuessMove(from, to, promotion);
  const g = state.game;
  const fenBefore = g.fen();
  let move;
  try {
    move = g.move({ from, to, promotion: promotion || 'q' });
  } catch {
    return false;
  }
  clearHint();
  const ply = g.history().length - 1;
  if ($('coach-on').checked && analyst) {
    state.reviews[ply] = { pending: true, san: move.san, color: move.color };
    coachReview(fenBefore, move, ply, state.gameId);
  }
  refresh();
  if (!g.isGameOver()) computerMove();
  return true;
}

async function coachReview(fenBefore, move, ply, gid) {
  const fenAfter = new Chess(fenBefore);
  fenAfter.move(move);
  const before = await analyst.analyze(fenBefore, LIVE);
  let after;
  if (fenAfter.isGameOver()) {
    after = { lines: [{ score: fenAfter.isCheckmate() ? { mate: move.color === 'w' ? 1 : -1 } : { cp: 0 }, pv: [] }] };
  } else after = await analyst.analyze(fenAfter.fen(), { depth: 12, multipv: 1 });
  if (gid !== state.gameId || !before || !after) return;
  const r = reviewMove({ fenBefore, move, before, after });
  state.reviews[ply] = { ...r, color: move.color };
  state.evals[ply] = r.evalAfter;
  renderPlayPanel();
}

async function computerMove() {
  if (!opponent) return;
  const gid = state.gameId;
  state.thinking = true;
  renderStatus();
  const fen = state.game.fen();
  const skill = state.skill;
  // Levels 0-1 are made beatable for novices: a shallow search plus occasional random moves.
  const r = skill <= 1
    ? await opponent.analyze(fen, { depth: skill + 1, skill: 0, multipv: 1, movetime: undefined })
    : await opponent.analyze(fen, { movetime: 250 + skill * 60, skill, multipv: 1 });
  await new Promise((res) => setTimeout(res, 350));
  if (gid !== state.gameId || state.game.fen() !== fen) return;
  state.thinking = false;
  let m = r && r.bestmove ? uciToMove(fen, r.bestmove) : null;
  if (skill <= 1 && Math.random() < (skill === 0 ? 0.3 : 0.12)) {
    const legal = new Chess(fen).moves({ verbose: true });
    m = legal[Math.floor(Math.random() * legal.length)];
  }
  if (!m) {
    refresh();
    return;
  }
  const move = state.game.move({ from: m.from, to: m.to, promotion: m.promotion });
  const ply = state.game.history().length - 1;
  state.reviews[ply] = { opponent: true, san: move.san, color: move.color, ideas: explainOpponentMove(fen, move) };
  refresh();
}

function renderStatus() {
  const g = state.game;
  let s;
  if (g.isGameOver()) s = `<b>${gameOverText(g)}</b> Press "New game" to play again, or open the Moves list to review.`;
  else if (state.thinking) s = '<span class="spinner"></span> Computer is thinking…';
  else if (g.turn() === state.userColor) s = `<b>Your move</b> (${COLOR_NAME[state.userColor]}). ${g.inCheck() ? '<span class="neg">You are in check!</span>' : 'Run the checklist below first.'}`;
  else s = 'Waiting…';
  $('status').innerHTML = s;
}

function renderPlayPanel() {
  renderStatus();
  renderChecklist();
  renderFeed();
  renderMoveList();
  renderEvalGraph();
}

function renderChecklist() {
  const g = state.game;
  const el = $('checklist');
  if (g.isGameOver()) {
    el.innerHTML = '<li class="muted">Game over. Scroll the coach feed to see where the game turned.</li>';
    return;
  }
  const me = state.userColor;
  if (g.turn() !== me) {
    el.innerHTML = '<li class="muted">Opponent to move. Meanwhile: what would you play if it were your turn?</li>';
    return;
  }
  const a = positionAnalysis(g);
  const items = [];
  // 1. what did the opponent just do?
  const hist = g.history({ verbose: true });
  const last = hist[hist.length - 1];
  if (last) {
    const rev = state.reviews[hist.length - 1];
    const ideas = rev && rev.ideas ? rev.ideas : [];
    items.push({ t: 'What changed?', d: `Your opponent played <b>${esc(last.san)}</b>: it ${ideas.map(esc).join('; ')}.` });
  } else items.push({ t: 'Opening principles', d: 'Control the centre (e4/d4), develop knights and bishops, castle early, and don\'t move one piece twice without a reason.' });

  // 2. threats against me
  const threats = a.threats;
  items.push({
    t: 'What are they threatening?',
    d: threats.length ? threats.slice(0, 3).map((t) => `<span class="neg">${esc(t.san)}</span>${t.kind === 'mate' ? ' (MATE!)' : t.captured ? ` wins your ${NAME[t.captured]}` : ''}`).join(', ') + '. Deal with this first (move, defend, block, or counter with something bigger).' : 'No direct threats. You have a free hand to improve your position.',
    tone: threats.length ? 'bad' : 'good',
  });
  // 3. my loose pieces
  const loose = a.safety.filter((p) => p.color === me && ['hanging', 'losing'].includes(p.status));
  if (loose.length) items.push({ t: 'Your pieces in danger', d: loose.map((p) => `${pieceLabel(p, p.sq)} (attacked ${p.attackers.length}×, defended ${p.defenders.length}×)`).join('; '), tone: 'bad' });
  // 4. CCT for me
  const opps = a.opportunities;
  const mates = opps.filter((o) => o.kind === 'mate');
  const wins = opps.filter((o) => o.kind === 'win');
  const checks = opps.filter((o) => o.kind === 'check');
  let cct = '';
  if (mates.length) cct += `<span class="pos">Checkmate available: ${esc(mates[0].san)}!</span> `;
  if (wins.length) cct += `Captures that seem to win material: ${wins.slice(0, 3).map((w) => `<b>${esc(w.san)}</b> (+${w.gain})`).join(', ')}. `;
  if (checks.length) cct += `Checks: ${checks.slice(0, 4).map((c) => esc(c.san)).join(', ')}. `;
  items.push({ t: 'Checks, captures, threats', d: cct || 'No winning captures or checks. Look for quiet moves that create a threat.', tone: mates.length || wins.length ? 'good' : '' });
  // 5. plan
  const notes = imbalances(a, me).slice(0, 4);
  items.push({ t: 'Imbalances → plan', d: '<ul>' + notes.map((n) => `<li class="${n.tone}">${esc(n.text)}</li>`).join('') + '</ul>' });
  items.push({ t: 'Blunder check', d: 'Before you release the piece: after my move, what are ALL their checks and captures? Is anything I moved away from now undefended?' });
  el.innerHTML = items.map((i) => `<li class="${i.tone || ''}"><b>${i.t}</b><div>${i.d}</div></li>`).join('');
}

function renderFeed() {
  const g = state.game;
  const hist = g.history();
  const out = [];
  for (let i = hist.length - 1; i >= 0; i--) {
    const r = state.reviews[i];
    if (!r) continue;
    const num = `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}`;
    if (r.opponent) {
      out.push(`<div class="fb opp"><div class="fb-head"><span class="mv">${num}${esc(r.san)}</span><span class="muted small">opponent</span></div><div class="small">Idea: ${r.ideas.map(esc).join('; ')}</div></div>`);
    } else if (r.pending) {
      out.push(`<div class="fb"><div class="fb-head"><span class="mv">${num}${esc(r.san)}</span><span class="muted small"><span class="spinner"></span> coach is analysing…</span></div></div>`);
    } else if (r.cls) {
      const c = CLASSES[r.cls];
      out.push(`<div class="fb ${c.cls}"><div class="fb-head"><span class="mv">${num}${esc(r.san)}</span><span class="badge ${c.cls}">${c.icon} ${c.label}</span><span class="muted small">eval ${r.evalText}${r.drop >= 3 ? ` · −${r.drop}% win chance` : ''}</span></div>${r.reasons.map((x) => `<div class="small">${esc(x)}</div>`).join('')}</div>`);
    }
  }
  $('feed').innerHTML = out.join('') || '<div class="muted small">Make a move and the coach will explain how good it was and why.</div>';
  // accuracy
  const mine = state.reviews.filter((r) => r && r.cls && !r.opponent);
  if (mine.length) {
    const count = (k) => mine.filter((r) => r.cls === k).length;
    $('accuracy').innerHTML = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'].map((k) => `<span class="badge ${k}" title="${CLASSES[k].label}">${CLASSES[k].icon} ${count(k)}</span>`).join(' ');
  } else $('accuracy').textContent = '';
}

function renderMoveList() {
  const hist = state.game.history();
  let h = '';
  for (let i = 0; i < hist.length; i += 2) {
    const cell = (j) => {
      if (j >= hist.length) return '<span></span>';
      const r = state.reviews[j];
      const c = r && r.cls ? CLASSES[r.cls] : null;
      return `<span class="mvc ${c ? c.cls : ''}">${esc(hist[j])}${c && ['inaccuracy', 'mistake', 'blunder'].includes(r.cls) ? c.icon : ''}</span>`;
    };
    h += `<div class="mvrow"><span class="num">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</div>`;
  }
  $('movelist').innerHTML = h || '<span class="muted small">No moves yet.</span>';
}

function renderEvalGraph() {
  const ev = state.evals;
  const n = state.game.history().length;
  const svg = $('evalgraph');
  if (n < 2) {
    svg.innerHTML = '';
    return;
  }
  const pts = [];
  let last = 50;
  for (let i = 0; i < n; i++) {
    if (ev[i]) last = winPct(ev[i]);
    pts.push([(i / (n - 1)) * 300, 60 - (last / 100) * 60]);
  }
  svg.innerHTML = `<rect x="0" y="0" width="300" height="60" class="eg-bg"/><line x1="0" y1="30" x2="300" y2="30" class="eg-mid"/><path class="eg-area" d="M0,60 ${pts.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} L300,60 Z"/>`;
}

$('new-game').onclick = newGame;
$('flip').onclick = () => {
  state.orientation = opp(state.orientation);
  board.setOrientation(state.orientation);
  updateOverlays();
  setEvalBarOrientation();
};
function setEvalBarOrientation() {
  $('evalbar').classList.toggle('flipped', state.orientation === 'b');
}
$('undo').onclick = () => {
  if (state.thinking) return;
  const g = state.game;
  if (!g.history().length) return;
  state.gameId++; // drop pending coach work for undone moves
  g.undo();
  if (g.turn() !== state.userColor && g.history().length) g.undo();
  state.reviews.length = g.history().length;
  state.evals.length = g.history().length;
  clearHint();
  refresh();
  if (g.turn() !== state.userColor) computerMove();
};
$('hint').onclick = async () => {
  if (state.tab !== 'play' || !canUserMove()) return;
  const fen = state.game.fen();
  state.hintStep++;
  const r = await analyst.analyze(fen, LIVE);
  if (!r || state.game.fen() !== fen || !r.lines[0]) return;
  const m = uciToMove(fen, r.lines[0].pv[0]);
  if (state.hintStep === 1) {
    state.hintSquare = m.from;
    $('status').innerHTML = `💡 Hint 1: the strongest move is with your <b>${NAME[m.piece]}</b> on ${m.from} (highlighted). Why might it want to move? Press Hint again for the target square.`;
  } else {
    state.hintArrow = { from: m.from, to: m.to };
    const line = numberedLine(fen, pvToSan(fen, r.lines[0].pv, 5));
    $('status').innerHTML = `💡 Hint 2: <b>${esc(m.san)}</b>. Engine line: ${esc(line)}`;
  }
  updateOverlays();
};
$('skill').oninput = () => {
  state.skill = Number($('skill').value);
  $('skill-label').textContent = skillName(state.skill);
};
function skillName(s) {
  if (s <= 1) return `Novice (${s})`;
  if (s <= 2) return `Beginner (${s})`;
  if (s <= 6) return `Casual (${s})`;
  if (s <= 11) return `Club player (${s})`;
  if (s <= 16) return `Expert (${s})`;
  return `Master (${s})`;
}
$('copy-pgn').onclick = () => {
  navigator.clipboard?.writeText(state.game.pgn()).then(() => ($('copy-pgn').textContent = 'Copied!'));
  setTimeout(() => ($('copy-pgn').textContent = 'Copy PGN'), 1500);
};
$('engine-on').onchange = () => startLive();

// ---------- STUDY MODE ----------
function loadStudy(def) {
  const sans = pgnToSans(def.pgn);
  const c = new Chess();
  const chesses = [new Chess()];
  const moves = [];
  for (const s of sans) {
    let m;
    try {
      m = c.move(s);
    } catch {
      throw new Error(`Illegal or unreadable move "${s}" after ${moves.length} plies.`);
    }
    moves.push(m);
    chesses.push(new Chess(c.fen()));
  }
  // keep history for repetition detection is not needed in study; FEN copies are enough
  state.study = { def, sans: moves.map((m) => m.san), moves, chesses, ply: 0 };
  const winner = def.result === '0-1' ? 'b' : 'w';
  state.guess.color = winner;
  $('guess-color').value = winner;
  state.guess.tried = state.guess.found = 0;
  state.guess.feedback = null;
  state.orientation = state.guess.on ? state.guess.color : winner;
  board.setOrientation(state.orientation);
  renderGameList();
  renderGameInfo();
  refresh();
}

function renderGameList() {
  $('game-list').innerHTML = GAMES.map(
    (g) => `<button class="game-btn ${state.study && state.study.def.id === g.id ? 'active' : ''}" data-id="${g.id}"><b>${esc(g.title)}</b><span class="small muted">${esc(g.white)} – ${esc(g.black)}, ${g.year}</span></button>`,
  ).join('');
}
$('game-list').addEventListener('click', (e) => {
  const b = e.target.closest('.game-btn');
  if (!b) return;
  stopAuto();
  loadStudy(GAMES.find((g) => g.id === b.dataset.id));
});

function renderGameInfo() {
  const d = state.study.def;
  $('game-info').innerHTML = `<h3>${esc(d.title)} <span class="muted small">${esc(d.result)}</span></h3>
    <div class="small muted">${esc(d.white)} (White) vs ${esc(d.black)} (Black) · ${esc(d.event)}, ${d.year}</div>
    ${d.theme ? `<p class="theme">Theme: <b>${esc(d.theme)}</b></p>` : ''}
    ${d.lessons ? `<div class="small"><b>Patterns to learn:</b><ul>${d.lessons.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}`;
}

function renderStudyPanel() {
  const s = state.study;
  if (!s) return;
  const c = currentChess();
  $('st-ply').textContent = `ply ${s.ply} / ${s.sans.length}`;
  // note for the move just played
  const notes = s.def.notes || {};
  const lastSan = s.ply ? s.sans[s.ply - 1] : null;
  const num = s.ply ? `${Math.ceil(s.ply / 2)}${s.ply % 2 ? '.' : '...'}` : '';
  let noteHtml = '';
  if (s.ply === 0) noteHtml = `<div class="muted">Starting position. Press ▶ or use the → key to step through. ${state.guess.on ? 'You are in guess mode: when it is ' + COLOR_NAME[state.guess.color] + '\'s turn, play the move you think the master chose.' : 'Tip: turn on "Guess the move" to train like a master.'}</div>`;
  else noteHtml = `<div class="note-move">${num}${esc(lastSan)}</div>${notes[s.ply] ? `<div>${esc(notes[s.ply])}</div>` : `<div class="small"><span class="muted">No note for this move. What the board says:</span> it ${esc(explainOpponentMove(s.chesses[s.ply - 1].fen(), s.moves[s.ply - 1]).join('; ').replace(/\byour\b/g, 'the'))}.</div>`}`;
  if (s.ply === s.sans.length) noteHtml += `<div class="result">Result: ${c.isCheckmate() ? `${c.turn() === 'w' ? '0-1' : '1-0'} (checkmate)` : esc(s.def.result || '*')}</div>`;
  $('note').innerHTML = noteHtml;

  // guess feedback
  const fb = state.guess.feedback;
  let ins = '';
  if (state.guess.on && fb) {
    ins = `<div class="guess ${fb.correct ? 'ok' : fb.close ? 'close' : 'miss'}">${fb.html}</div><button id="guess-continue" class="primary">Continue ▶</button>`;
  } else if (state.guess.on && canUserMove()) {
    ins = `<div class="guess ask">🤔 <b>Your turn to think like ${esc(state.guess.color === 'w' ? s.def.white : s.def.black)}.</b> Use the checklist: what changed, what is threatened, which forcing moves exist, which piece is worst? Then play your move on the board.</div>`;
  }
  $('st-insight').innerHTML = ins;
  const cont = $('guess-continue');
  if (cont) cont.onclick = () => {
    // play the master's move, then let the opponent's reply show
    state.guess.feedback = null;
    s.ply = Math.min(s.sans.length, s.ply + 1);
    refresh();
  };
  $('guess-score').textContent = state.guess.tried ? `found ${state.guess.found}/${state.guess.tried}` : '';

  // story
  const a = positionAnalysis(c);
  const side = c.turn();
  $('st-story').innerHTML = c.isGameOver()
    ? `<li>${gameOverText(c)}</li>`
    : `<li class="muted">Seen through the eyes of <b>${COLOR_NAME[side]}</b> (to move): "you" = ${COLOR_NAME[side]}.</li>` + imbalances(a, side).map((n) => `<li class="${n.tone}">${esc(n.text)}</li>`).join('');

  // moves
  let h = '';
  for (let i = 0; i < s.sans.length; i += 2) {
    const cell = (j) => (j < s.sans.length ? `<span class="mvc st ${j + 1 === s.ply ? 'cur' : ''} ${notes[j + 1] ? 'noted' : ''}" data-ply="${j + 1}">${state.guess.on && j >= s.ply ? '…' : esc(s.sans[j])}</span>` : '<span></span>');
    h += `<div class="mvrow"><span class="num">${i / 2 + 1}.</span>${cell(i)}${cell(i + 1)}</div>`;
  }
  $('st-moves').innerHTML = h;
}

$('st-moves').addEventListener('click', (e) => {
  const el = e.target.closest('[data-ply]');
  if (!el || state.guess.on) return;
  state.study.ply = Number(el.dataset.ply);
  refresh();
});

function stepStudy(d) {
  const s = state.study;
  if (!s) return;
  const np = Math.max(0, Math.min(s.sans.length, s.ply + d));
  if (np === s.ply) return;
  if (state.guess.on && d > 0 && canUserMove()) return; // must guess first
  s.ply = np;
  state.guess.feedback = null;
  refresh();
}
$('st-first').onclick = () => { stopAuto(); state.study && ((state.study.ply = 0), (state.guess.feedback = null), refresh()); };
$('st-last').onclick = () => { stopAuto(); if (state.study && !state.guess.on) { state.study.ply = state.study.sans.length; refresh(); } };
$('st-prev').onclick = () => { stopAuto(); stepStudy(-1); };
$('st-next').onclick = () => { stopAuto(); stepStudy(1); };
$('st-play').onclick = () => {
  if (state.autoplay) return stopAuto();
  $('st-play').textContent = '⏸ Stop';
  state.autoplay = setInterval(() => {
    const s = state.study;
    if (!s || s.ply >= s.sans.length || (state.guess.on && canUserMove())) return stopAuto();
    stepStudy(1);
  }, 1800);
};
function stopAuto() {
  clearInterval(state.autoplay);
  state.autoplay = null;
  $('st-play').textContent = '⏵ Auto';
}
document.addEventListener('keydown', (e) => {
  if (state.tab !== 'study' || e.target.closest('textarea,input,select')) return;
  if (e.key === 'ArrowRight') stepStudy(1);
  if (e.key === 'ArrowLeft') stepStudy(-1);
});

$('guess-on').onchange = () => {
  state.guess.on = $('guess-on').checked;
  state.guess.feedback = null;
  if (state.guess.on && state.study) {
    state.orientation = state.guess.color;
    board.setOrientation(state.orientation);
  }
  refresh();
};
$('guess-color').onchange = () => {
  state.guess.color = $('guess-color').value;
  state.orientation = state.guess.color;
  board.setOrientation(state.orientation);
  refresh();
};

async function onGuessMove(from, to, promotion) {
  const s = state.study;
  const c = currentChess();
  const fen = c.fen();
  let mine;
  try {
    mine = new Chess(fen).move({ from, to, promotion: promotion || 'q' });
  } catch {
    return false;
  }
  const master = s.moves[s.ply];
  state.guess.tried++;
  const correct = mine.san === master.san;
  if (correct) state.guess.found++;
  const note = (s.def.notes || {})[s.ply + 1];
  state.guess.feedback = {
    correct,
    master: { from: master.from, to: master.to },
    html: correct
      ? `✅ <b>${esc(master.san)}</b>: exactly what the master played!${note ? `<div class="small">${esc(note)}</div>` : ''}`
      : `<span class="spinner"></span> You played <b>${esc(mine.san)}</b>; the master played <b>${esc(master.san)}</b> (green arrow). Asking the engine to compare…`,
  };
  refresh();
  if (!correct && analyst) {
    const [ra, rb] = await Promise.all([
      evalAfterMove(fen, mine),
      evalAfterMove(fen, master),
    ]);
    if (!state.guess.feedback || state.study !== s || currentChess().fen() !== fen) return;
    const col = c.turn();
    const sa = ra;
    const sb = rb;
    const wa = sa ? winFor(sa, col) : null;
    const wb = sb ? winFor(sb, col) : null;
    const diff = wa != null && wb != null ? wb - wa : null;
    const close = diff != null && diff < 5;
    state.guess.feedback.close = close;
    state.guess.feedback.html = `You played <b>${esc(mine.san)}</b> (eval ${formatScore(sa)}); the master played <b>${esc(master.san)}</b> (eval ${formatScore(sb)}, green arrow).
      <div class="small">${close ? (diff < 0 ? 'The engine actually likes your move more! Masters choose moves that fit their plan and style, not only the top engine line.' : 'Very close: your move is about as good. Compare the ideas behind the two moves.') : `The master\'s move is clearly stronger (about ${Math.round(diff)}% more winning chances). Try to see what it does that yours doesn\'t.`}</div>
      ${note ? `<div class="small"><b>Why:</b> ${esc(note)}</div>` : ''}`;
    renderStudyPanel();
  }
  return false; // the board is re-rendered from the study position, not the guess
}

/** White-POV score of the position after move m, handling game-ending moves. */
async function evalAfterMove(fen, m) {
  const c = new Chess(fen);
  c.move({ from: m.from, to: m.to, promotion: m.promotion });
  if (c.isCheckmate()) return { mate: m.color === 'w' ? 1 : -1 };
  if (c.isGameOver()) return { cp: 0 };
  const r = await analyst.analyze(c.fen(), { depth: 12, multipv: 1 });
  return r && r.lines[0] ? r.lines[0].score : null;
}

$('pgn-load').onclick = () => {
  const text = $('pgn-input').value.trim();
  if (!text) return;
  const tag = (k) => (text.match(new RegExp(`\\[${k} "([^"]*)"\\]`)) || [])[1];
  const def = {
    id: 'custom-' + Date.now(),
    title: tag('Event') && tag('White') ? `${tag('White')} – ${tag('Black')}` : 'Your game',
    white: tag('White') || 'White',
    black: tag('Black') || 'Black',
    event: tag('Event') || 'Custom PGN',
    year: (tag('Date') || '').slice(0, 4) || '',
    result: tag('Result') || '*',
    pgn: text,
    notes: {},
  };
  try {
    loadStudy(def);
    $('pgn-error').textContent = '';
  } catch (e) {
    $('pgn-error').textContent = e.message;
  }
};

// ---------- tabs ----------
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('.tab');
  if (!b) return;
  setTab(b.dataset.tab);
});
function setTab(t) {
  stopAuto();
  state.tab = t;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  for (const p of ['play', 'study', 'learn']) $('panel-' + p).classList.toggle('hidden', p !== t);
  document.body.classList.toggle('learn-mode', t === 'learn');
  if (t === 'learn') return;
  if (t === 'study' && !state.study) loadStudy(GAMES[0]);
  if (t === 'play') {
    state.orientation = state.userColor;
    board.setOrientation(state.orientation);
  } else board.setOrientation(state.orientation);
  refresh();
}

// ---------- boot ----------
$('panel-learn').innerHTML = LEARN_HTML;
showHover(null);
$('skill').value = state.skill;
$('skill').oninput();
renderToggles();
setEvalBarOrientation();
refresh();
// Handy for debugging from the browser console.
window.chessCoach = { state, refresh, newGame };
if (!analyst) $('engine-lines').textContent = 'Engine failed to load. Serve this folder over http (npm start), not file://.';
