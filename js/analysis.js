// Position analysis: the "why" layer. Pure functions over a chess.js instance,
// usable in the browser and in node tests.
import { Chess } from '../vendor/chess.js';

export const FILES = 'abcdefgh';
export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 1000 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const COLOR_NAME = { w: 'White', b: 'Black' };
export const opp = (c) => (c === 'w' ? 'b' : 'w');

export const allSquares = () => {
  const out = [];
  for (let r = 8; r >= 1; r--) for (const f of FILES) out.push(f + r);
  return out;
};
const SQUARES = allSquares();
const fileIdx = (sq) => FILES.indexOf(sq[0]);
const rankOf = (sq) => Number(sq[1]);
const sqAt = (f, r) => (f >= 0 && f < 8 && r >= 1 && r <= 8 ? FILES[f] + r : null);

export function pieceLabel(p, sq) {
  return `${NAME[p.type]} on ${sq}`;
}

/** List every piece: [{sq, type, color}] */
export function pieces(chess) {
  const out = [];
  for (const sq of SQUARES) {
    const p = chess.get(sq);
    if (p) out.push({ sq, type: p.type, color: p.color });
  }
  return out;
}

/**
 * Square control: for every square, which pieces of each colour attack it.
 * Uses chess.js attackers(), which counts defence of own pieces and attacks by
 * pinned pieces (what a player "sees"), unlike legal-move generation.
 */
export function controlMap(chess) {
  const map = {};
  for (const sq of SQUARES) {
    map[sq] = { w: chess.attackers(sq, 'w'), b: chess.attackers(sq, 'b') };
  }
  return map;
}

/**
 * Static exchange evaluation: material won by `side` if it starts capturing on
 * a square holding a piece worth targetVal, each side recapturing with its
 * cheapest piece first and allowed to stop when continuing loses. Ignores
 * x-rays and pins, so it is an approximation.
 */
export function see(targetVal, attackerVals, defenderVals) {
  const sides = [[...attackerVals].sort((a, b) => a - b), [...defenderVals].sort((a, b) => a - b)];
  if (!sides[0].length) return 0;
  const gain = [targetVal];
  let onSquare = sides[0].shift();
  let s = 0;
  let d = 0;
  for (;;) {
    s ^= 1;
    if (!sides[s].length) break;
    d++;
    gain[d] = onSquare - gain[d - 1];
    onSquare = sides[s].shift();
  }
  while (d > 0) {
    gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
    d--;
  }
  return gain[0] + 0; // normalise -0
}

const valsOf = (chess, squares) => squares.map((s) => VALUE[chess.get(s).type]);

/**
 * Safety of every piece.
 * status: 'hanging'   attacked and not defended
 *         'losing'    the opponent wins material by capturing (e.g. attacked by a cheaper piece)
 *         'attacked'  attacked but adequately defended
 *         'loose'     not defended (nothing attacks it yet, but loose pieces drop off)
 *         'safe'
 */
export function pieceSafety(chess, control = controlMap(chess)) {
  const out = [];
  for (const p of pieces(chess)) {
    if (p.type === 'k') continue;
    const atk = control[p.sq][opp(p.color)];
    const def = control[p.sq][p.color];
    const loss = atk.length ? see(VALUE[p.type], valsOf(chess, atk), valsOf(chess, def)) : 0;
    let status = 'safe';
    if (atk.length && !def.length) status = 'hanging';
    else if (loss > 0) status = 'losing';
    else if (atk.length) status = 'attacked';
    else if (!def.length && p.type !== 'p') status = 'loose';
    out.push({ ...p, attackers: atk, defenders: def, loss, status });
  }
  return out;
}

/** Same position with the other side to move (what would they do if you "passed"?). */
export function flipped(chess) {
  if (chess.inCheck()) return null;
  const parts = chess.fen().split(' ');
  parts[1] = opp(parts[1]);
  parts[3] = '-';
  try {
    const c = new Chess(parts.join(' '));
    return c;
  } catch {
    return null;
  }
}

/**
 * Forcing moves for the side to move in `chess`: checkmates, checks, and
 * captures that win material. These are the "CCT" a strong player scans first.
 */
export function forcingMoves(chess) {
  const out = [];
  const moves = chess.moves({ verbose: true });
  for (const m of moves) {
    let kind = null;
    let gain = 0;
    if (m.captured) {
      const after = new Chess(chess.fen());
      after.move(m);
      const recapturers = after.attackers(m.to, opp(m.color));
      const supporters = after.attackers(m.to, m.color);
      // We gained the captured piece; then the opponent may win our capturer back.
      const back = recapturers.length
        ? see(VALUE[m.piece], valsOf(after, recapturers), valsOf(after, supporters))
        : 0;
      gain = VALUE[m.captured] - Math.max(0, back);
      if (gain > 0) kind = 'win';
    }
    if (m.san.includes('#')) kind = 'mate';
    else if (m.san.includes('+')) kind = kind || 'check';
    if (!kind && m.flags.includes('p')) kind = 'promote';
    if (kind) out.push({ from: m.from, to: m.to, san: m.san, kind, gain, piece: m.piece, captured: m.captured });
  }
  const order = { mate: 0, win: 1, promote: 2, check: 3 };
  out.sort((a, b) => order[a.kind] - order[b.kind] || b.gain - a.gain);
  return out;
}

/** What the side NOT to move threatens right now (if the mover did nothing). */
export function threatsAgainst(chess) {
  const f = flipped(chess);
  if (!f) return [];
  return forcingMoves(f).filter((m) => m.kind === 'mate' || m.kind === 'win');
}

const DIRS = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRS.q = [...DIRS.r, ...DIRS.b];

/** Pins and skewers created by every slider on the board. */
export function pinsAndSkewers(chess) {
  const out = [];
  for (const p of pieces(chess)) {
    if (!DIRS[p.type]) continue;
    for (const [df, dr] of DIRS[p.type]) {
      let f = fileIdx(p.sq) + df;
      let r = rankOf(p.sq) + dr;
      let first = null;
      while (sqAt(f, r)) {
        const sq = sqAt(f, r);
        const q = chess.get(sq);
        if (q) {
          if (!first) {
            if (q.color === p.color) break;
            first = { sq, ...q };
          } else {
            if (q.color === first.color) {
              if (q.type === 'k') out.push({ type: 'pin', absolute: true, by: p.sq, piece: first.sq, behind: sq });
              else if (first.type === 'k' || (VALUE[first.type] > VALUE[q.type] && VALUE[first.type] >= VALUE[p.type]))
                out.push({ type: 'skewer', by: p.sq, piece: first.sq, behind: sq });
              else if (VALUE[q.type] > VALUE[first.type])
                out.push({ type: 'pin', absolute: false, by: p.sq, piece: first.sq, behind: sq });
            }
            break;
          }
        }
        f += df;
        r += dr;
      }
    }
  }
  return out;
}

/** Pawn structure facts per colour. */
export function pawnStructure(chess) {
  const res = { w: { doubled: [], isolated: [], passed: [] }, b: { doubled: [], isolated: [], passed: [] } };
  const pawns = { w: [], b: [] };
  for (const p of pieces(chess)) if (p.type === 'p') pawns[p.color].push(p.sq);
  for (const c of ['w', 'b']) {
    const files = pawns[c].map(fileIdx);
    for (const sq of pawns[c]) {
      const f = fileIdx(sq);
      const r = rankOf(sq);
      if (files.filter((x) => x === f).length > 1) res[c].doubled.push(sq);
      if (!files.includes(f - 1) && !files.includes(f + 1)) res[c].isolated.push(sq);
      const blocked = pawns[opp(c)].some((e) => {
        const ef = fileIdx(e);
        const er = rankOf(e);
        return Math.abs(ef - f) <= 1 && (c === 'w' ? er > r : er < r);
      });
      if (!blocked) res[c].passed.push(sq);
    }
  }
  return res;
}

/**
 * Outposts for colour c: squares in the opponent's half (ranks 4-6 for White,
 * 5-3 for Black) defended by one of c's pawns and which no enemy pawn can
 * ever attack. Perfect homes for knights.
 */
export function outposts(chess, c) {
  const out = [];
  const enemyPawns = pieces(chess).filter((p) => p.type === 'p' && p.color === opp(c)).map((p) => p.sq);
  const ranks = c === 'w' ? [4, 5, 6] : [5, 4, 3];
  for (const r of ranks) {
    for (let f = 0; f < 8; f++) {
      const sq = sqAt(f, r);
      const occ = chess.get(sq);
      if (occ && occ.color === c && occ.type === 'p') continue;
      const pawnGuard = chess.attackers(sq, c).some((s) => chess.get(s).type === 'p');
      if (!pawnGuard) continue;
      const canBeHit = enemyPawns.some((e) => {
        const ef = fileIdx(e);
        const er = rankOf(e);
        return Math.abs(ef - f) === 1 && (c === 'w' ? er > r : er < r);
      });
      if (!canBeHit) out.push(sq);
    }
  }
  return out;
}

export function kingSafety(chess, c) {
  const k = pieces(chess).find((p) => p.type === 'k' && p.color === c);
  if (!k) return null;
  const f = fileIdx(k.sq);
  const r = rankOf(k.sq);
  const zone = [];
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    const s = sqAt(f + df, r + dr);
    if (s) zone.push(s);
  }
  let attacks = 0;
  const attackedSquares = [];
  for (const s of zone) {
    const n = chess.attackers(s, opp(c)).length;
    if (n) attackedSquares.push(s);
    attacks += n;
  }
  const dir = c === 'w' ? 1 : -1;
  let shield = 0;
  for (let df = -1; df <= 1; df++) for (const dr of [1, 2]) {
    const s = sqAt(f + df, r + dr * dir);
    const p = s && chess.get(s);
    if (p && p.type === 'p' && p.color === c) shield++;
  }
  const homeRank = c === 'w' ? 1 : 8;
  const castled = r === homeRank && (f >= 6 || f <= 2);
  const centre = f >= 3 && f <= 4;
  return { square: k.sq, zone, attacks, attackedSquares, shield, castled, centre };
}

/** How many squares each piece reaches (attacked squares not holding own pieces). */
export function mobility(chess, control = controlMap(chess)) {
  const reach = {};
  for (const sq of SQUARES) {
    for (const c of ['w', 'b']) {
      for (const from of control[sq][c]) {
        const occ = chess.get(sq);
        if (occ && occ.color === c) continue;
        reach[from] = (reach[from] || 0) + 1;
      }
    }
  }
  return reach;
}

export function material(chess) {
  const m = { w: 0, b: 0 };
  for (const p of pieces(chess)) if (p.type !== 'k') m[p.color] += VALUE[p.type];
  return m;
}

/** Full picture of a position, used by the overlays and the coach. */
export function analyze(chess) {
  const control = controlMap(chess);
  const turn = chess.turn();
  const safety = pieceSafety(chess, control);
  const reach = mobility(chess, control);
  const pawns = pawnStructure(chess);
  const centre = { w: 0, b: 0 };
  for (const s of ['d4', 'd5', 'e4', 'e5']) {
    centre.w += control[s].w.length;
    centre.b += control[s].b.length;
  }
  const territory = { w: 0, b: 0 };
  for (const s of SQUARES) {
    const d = control[s].w.length - control[s].b.length;
    if (d > 0) territory.w++;
    else if (d < 0) territory.b++;
  }
  const developed = { w: 0, b: 0 };
  for (const p of pieces(chess)) {
    if ((p.type === 'n' || p.type === 'b') && rankOf(p.sq) !== (p.color === 'w' ? 1 : 8)) developed[p.color]++;
  }
  const worst = {};
  for (const c of ['w', 'b']) {
    const cand = pieces(chess).filter((p) => p.color === c && 'nbrq'.includes(p.type));
    cand.sort((a, b) => (reach[a.sq] || 0) - (reach[b.sq] || 0));
    worst[c] = cand[0] ? { ...cand[0], reach: reach[cand[0].sq] || 0 } : null;
  }
  return {
    turn,
    control,
    safety,
    reach,
    pawns,
    centre,
    territory,
    developed,
    worst,
    material: material(chess),
    pins: pinsAndSkewers(chess),
    opportunities: forcingMoves(chess),
    threats: threatsAgainst(chess),
    outposts: { w: outposts(chess, 'w'), b: outposts(chess, 'b') },
    king: { w: kingSafety(chess, 'w'), b: kingSafety(chess, 'b') },
  };
}

/** Plain-language summary of imbalances from the point of view of colour `me`. */
export function imbalances(a, me) {
  const them = opp(me);
  const notes = [];
  const md = a.material[me] - a.material[them];
  if (md > 0) notes.push({ tone: 'good', text: `You are up ${md} point${md > 1 ? 's' : ''} of material. Trade pieces (not pawns) to simplify toward a won endgame.` });
  else if (md < 0) notes.push({ tone: 'bad', text: `You are down ${-md} point${md < -1 ? 's' : ''} of material. Look for activity and complications; avoid trades.` });
  else notes.push({ tone: 'neutral', text: 'Material is level, so the battle is about squares, king safety and piece activity.' });

  const cd = a.centre[me] - a.centre[them];
  if (Math.abs(cd) >= 2)
    notes.push({ tone: cd > 0 ? 'good' : 'bad', text: cd > 0 ? `You control the centre (${a.centre[me]} vs ${a.centre[them]} attacks on d4/d5/e4/e5). Central control lets your pieces switch flanks quickly.` : `Your opponent controls the centre (${a.centre[them]} vs ${a.centre[me]}). Challenge it with a pawn break or piece pressure.` });

  const td = a.territory[me] - a.territory[them];
  if (Math.abs(td) >= 5)
    notes.push({ tone: td > 0 ? 'good' : 'bad', text: `Space: you dominate ${a.territory[me]} squares vs ${a.territory[them]}. ${td > 0 ? 'More space means more room for your pieces; avoid exchanges that free your opponent.' : 'You are cramped. Exchanges usually help the side with less space.'}` });

  const ks = a.king[me];
  const kt = a.king[them];
  if (ks) {
    if (ks.attacks >= 4 || (ks.centre && !ks.castled && a.developed[them] >= 2))
      notes.push({ tone: 'bad', text: `Your king on ${ks.square} is exposed (${ks.attacks} enemy attacks on its zone, ${ks.shield} shield pawns). Safety first: castle, block lines, or trade attackers.` });
  }
  if (kt && (kt.attacks >= 4 || (kt.shield <= 1 && !kt.castled)))
    notes.push({ tone: 'good', text: `The enemy king on ${kt.square} looks vulnerable (${kt.attacks} of your attacks around it, ${kt.shield} shield pawns). Bring more pieces toward it.` });

  const dd = a.developed[me] - a.developed[them];
  if (dd <= -2) notes.push({ tone: 'bad', text: `Development: your opponent has ${a.developed[them]} minor pieces out vs your ${a.developed[me]}. Develop before going for pawns.` });
  else if (dd >= 2) notes.push({ tone: 'good', text: `You lead in development (${a.developed[me]} vs ${a.developed[them]} minor pieces out). Open the position before your opponent catches up.` });

  const p = a.pawns;
  if (p[me].passed.length) notes.push({ tone: 'good', text: `You have a passed pawn on ${p[me].passed.join(', ')}. "Passed pawns must be pushed": support it and blockade theirs.` });
  if (p[them].passed.length) notes.push({ tone: 'bad', text: `Enemy passed pawn on ${p[them].passed.join(', ')}. Blockade the square in front of it, ideally with a knight.` });
  if (p[me].isolated.length) notes.push({ tone: 'neutral', text: `Isolated pawn${p[me].isolated.length > 1 ? 's' : ''} on ${p[me].isolated.join(', ')}: no pawn can defend ${p[me].isolated.length > 1 ? 'them' : 'it'}, so pieces must.` });
  if (p[them].isolated.length) notes.push({ tone: 'good', text: `The enemy has isolated pawn${p[them].isolated.length > 1 ? 's' : ''} on ${p[them].isolated.join(', ')}. Pile up on ${p[them].isolated.length > 1 ? 'them' : 'it'} and occupy the square in front.` });
  if (p[me].doubled.length) notes.push({ tone: 'neutral', text: `Doubled pawns on ${p[me].doubled.join(', ')}.` });

  const op = a.outposts[me].filter((s) => s);
  if (op.length) notes.push({ tone: 'good', text: `Outpost${op.length > 1 ? 's' : ''} for you on ${op.slice(0, 4).join(', ')}: no enemy pawn can ever chase a piece away from ${op.length > 1 ? 'them' : 'it'}. Knights love these.` });

  const w = a.worst[me];
  if (w) notes.push({ tone: 'neutral', text: `Your least active piece is the ${pieceLabel(w, w.sq)}, which reaches ${w.reach} square${w.reach === 1 ? '' : 's'}. "Improve your worst piece" is a great default plan.` });
  return notes;
}
