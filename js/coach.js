// Turns engine numbers + position features into human explanations.
import { Chess } from '../vendor/chess.js';
import { analyze, NAME, opp, pieceLabel } from './analysis.js';
import { winPct, formatScore, scoreValue } from './engine.js';

export const CLASSES = {
  best: { label: 'Best move', icon: '★', cls: 'best' },
  excellent: { label: 'Excellent', icon: '✓', cls: 'excellent' },
  good: { label: 'Good', icon: '✓', cls: 'good' },
  inaccuracy: { label: 'Inaccuracy', icon: '?!', cls: 'inaccuracy' },
  mistake: { label: 'Mistake', icon: '?', cls: 'mistake' },
  blunder: { label: 'Blunder', icon: '??', cls: 'blunder' },
};

/** Win% for the given colour. */
export const winFor = (score, color) => (color === 'w' ? winPct(score) : 100 - winPct(score));

/** Convert a UCI line to SAN from a FEN (stops at the first illegal move). */
export function pvToSan(fen, pv, max = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      out.push(m.san);
    } catch {
      break;
    }
  }
  return out;
}

/** "12...Nf6 13.Bg5" style string. */
export function numberedLine(fen, sans) {
  const [, turn, , , , full] = fen.split(' ');
  let n = Number(full);
  let white = turn === 'w';
  const parts = [];
  sans.forEach((s, i) => {
    if (white) parts.push(`${n}.${s}`);
    else parts.push(i === 0 ? `${n}...${s}` : s);
    if (!white) n++;
    white = !white;
  });
  return parts.join(' ');
}

export function uciToMove(fen, uci) {
  if (!uci) return null;
  const c = new Chess(fen);
  try {
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
}

function describeMove(m) {
  if (!m) return '';
  if (m.san.includes('#')) return `${m.san} is checkmate`;
  const bits = [];
  if (m.captured) bits.push(`captures the ${NAME[m.captured]} on ${m.to}`);
  if (m.flags.includes('k') || m.flags.includes('q')) bits.push('castles');
  if (m.promotion) bits.push(`promotes to a ${NAME[m.promotion]}`);
  if (m.san.includes('+')) bits.push('gives check');
  if (!bits.length) bits.push(`moves the ${NAME[m.piece]} to ${m.to}`);
  return `${m.san} ${bits.join(' and ')}`;
}

/**
 * Review the move just played.
 * before: engine result for the position before the move (multipv >= 1)
 * after:  engine result for the position after the move
 */
export function reviewMove({ fenBefore, move, before, after }) {
  const mover = move.color;
  const best = before.lines[0];
  const bestScore = best.score;
  const playedScore = after.lines[0] ? after.lines[0].score : bestScore;
  const bestUci = best.pv[0];
  const playedUci = move.from + move.to + (move.promotion || '');
  const drop = Math.max(0, winFor(bestScore, mover) - winFor(playedScore, mover));
  const isBest = playedUci === bestUci;
  const altIdx = before.lines.findIndex((l) => l.pv[0] === playedUci);

  let cls;
  if (isBest || drop < 1) cls = 'best';
  else if (drop < 3 || (altIdx > 0 && drop < 5)) cls = 'excellent';
  else if (drop < 7) cls = 'good';
  else if (drop < 13) cls = 'inaccuracy';
  else if (drop < 25) cls = 'mistake';
  else cls = 'blunder';
  // Don't shout "blunder" when the game is already decided either way.
  if ((cls === 'mistake' || cls === 'blunder') && winFor(playedScore, mover) > 90) cls = 'inaccuracy';

  const reasons = [];
  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenBefore);
  chessAfter.move(move);
  const aBefore = analyze(chessBefore);
  const aAfter = analyze(chessAfter);

  // 1. What the move did, in words.
  const positives = [];
  if (move.flags.includes('k') || move.flags.includes('q')) positives.push('gets your king to safety by castling');
  if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === (mover === 'w' ? '1' : '8')) positives.push('develops a new piece');
  if (['d4', 'd5', 'e4', 'e5'].includes(move.to)) positives.push('occupies the centre');
  const newThreats = aAfter.threats.filter((t) => !aBefore.opportunities.some((o) => o.san === t.san));
  // aAfter.threats = what the mover now threatens (mover is not to move in aAfter)
  if (aAfter.threats.length) {
    const t = aAfter.threats[0];
    positives.push(t.kind === 'mate' ? `threatens mate with ${t.san}` : `creates the threat ${t.san}`);
  }
  const newPins = aAfter.pins.filter((p) => p.by === move.to);
  if (newPins.length) positives.push(`${newPins[0].type === 'pin' ? 'pins' : 'skewers'} the piece on ${newPins[0].piece}`);

  // 2. Did it leave something en prise?
  const nowLoose = aAfter.safety.filter((p) => p.color === mover && (p.status === 'hanging' || p.status === 'losing'));
  const wasLoose = new Set(aBefore.safety.filter((p) => p.color === mover && (p.status === 'hanging' || p.status === 'losing')).map((p) => p.sq));

  const reply = uciToMove(chessAfter.fen(), after.lines[0] && after.lines[0].pv[0]);
  const bestMove = uciToMove(fenBefore, bestUci);

  if (move.san.includes('#')) positives.unshift('is checkmate');
  if (cls === 'best' || cls === 'excellent' || cls === 'good') {
    if (positives.length) reasons.push(`This ${positives.join(', ')}.`);
    const dropped = nowLoose.filter((p) => !wasLoose.has(p.sq) || p.sq === move.to);
    if (dropped.length) reasons.push(`Careful: your ${pieceLabel(dropped[0], dropped[0].sq)} is now ${dropped[0].status === 'hanging' ? 'undefended and attacked' : 'en prise'}${drop < 3 ? ' (the engine thinks it is fine here, maybe a deliberate sacrifice or the result barely changes)' : ''}.`);
    if (cls !== 'best' && bestMove) reasons.push(`The engine slightly preferred ${bestMove.san}.`);
  } else {
    const bad = [];
    for (const p of nowLoose) {
      const newly = !wasLoose.has(p.sq) || p.sq === move.to;
      if (newly) bad.push(`your ${pieceLabel(p, p.sq)} is now ${p.status === 'hanging' ? 'undefended and attacked' : `attacked ${p.attackers.length}× and defended ${p.defenders.length}×`}`);
    }
    if (bad.length) reasons.push(`After this, ${bad.slice(0, 2).join('; ')}.`);
    // Missed opponent threat
    const ignored = aBefore.threats.filter((t) => aAfter.opportunities.some((o) => o.san === t.san));
    if (ignored.length && !bad.length) reasons.push(`It ignores your opponent's threat ${ignored[0].san}.`);
    if (reply) {
      const sc = after.lines[0].score;
      const mateFor = sc.mate != null && (sc.mate > 0) === (opp(mover) === 'w');
      reasons.push(mateFor ? `Your opponent now has a forced mate starting with ${reply.san}.` : `The strongest reply is ${describeMove(reply)}.`);
    }
    if (bestMove) {
      const line = numberedLine(fenBefore, pvToSan(fenBefore, best.pv, 5));
      const missedWin = aBefore.opportunities.find((o) => o.san === bestMove.san && (o.kind === 'win' || o.kind === 'mate'));
      reasons.push(missedWin ? `You missed ${describeMove(bestMove)}${missedWin.kind === 'win' ? `, winning about ${missedWin.gain} point${missedWin.gain > 1 ? 's' : ''}` : ''}. Line: ${line}` : `Better was ${bestMove.san}. Engine line: ${line}`);
    }
    if (!bad.length && !ignored.length && positives.length) reasons.push(`(It does ${positives.join(', ')}, but that is not enough here.)`);
  }

  return {
    cls,
    san: move.san,
    drop: Math.round(drop),
    evalBefore: bestScore,
    evalAfter: playedScore,
    evalText: formatScore(playedScore),
    reasons,
    bestSan: bestMove && bestMove.san,
    newThreats,
  };
}

/** Explain what the opponent's last move is up to. */
export function explainOpponentMove(fenBefore, move) {
  const c = new Chess(fenBefore);
  c.move(move);
  const a = analyze(c);
  const ideas = [];
  if (move.captured) ideas.push(`takes your ${NAME[move.captured]} on ${move.to}`);
  if (move.san.includes('#')) {
    ideas.push('delivers checkmate');
    return ideas;
  }
  if (move.san.includes('+')) ideas.push('gives check');
  for (const t of a.threats.slice(0, 2)) {
    ideas.push(t.kind === 'mate' ? `threatens mate: ${t.san}` : `threatens ${t.san}${t.captured ? ` (wins your ${NAME[t.captured]})` : ''}`);
  }
  const pins = a.pins.filter((p) => p.by === move.to);
  for (const p of pins) ideas.push(`${p.type === 'pin' ? 'pins' : 'skewers'} your piece on ${p.piece}`);
  if (!ideas.length) {
    if ((move.piece === 'n' || move.piece === 'b') && move.from[1] === (move.color === 'w' ? '1' : '8')) ideas.push('develops a piece');
    else if (move.flags.includes('k') || move.flags.includes('q')) ideas.push('castles to safety');
    else if (['d4', 'd5', 'e4', 'e5', 'c4', 'c5', 'f4', 'f5'].includes(move.to) && move.piece === 'p') ideas.push('stakes a claim in the centre');
    else ideas.push(`improves the ${NAME[move.piece]} (no direct threat: think about its long-term idea)`);
  }
  const mateNow = a.opportunities.find((o) => o.kind === 'mate');
  if (mateNow) ideas.push(`leaves a mate in one on the board (${mateNow.san})`);
  return ideas;
}

export { scoreValue };
