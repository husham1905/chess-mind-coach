// Run with: npm test
import assert from 'node:assert/strict';
import { Chess } from '../vendor/chess.js';
import { GAMES, pgnToSans } from '../js/games.js';
import { analyze, see, pieceSafety, pinsAndSkewers, threatsAgainst, forcingMoves, outposts, controlMap, pawnStructure } from '../js/analysis.js';
import { reviewMove, numberedLine } from '../js/coach.js';

let passed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`✗ ${name}\n  ${e.message}`);
    process.exitCode = 1;
  }
};

// ---------- famous games ----------
const FINAL = {
  opera: { mate: true, lastSan: 'Rd8#' },
  immortal: { mate: true, lastSan: 'Be7#' },
  evergreen: { mate: true, lastSan: 'Bxe7#' },
  century: { mate: true, lastSan: 'Rc2#' },
  kasparov: { fen: '8/Q6p/6p1/5p2/5P2/2p3P1/3r3P/2K1k3 b - - 3 44' },
  fischer6: { fen: '4q2k/2r1r3/4PR1p/p1p5/P1Bp1Q1P/1P6/6P1/6K1 b - - 4 41' },
};

for (const g of GAMES) {
  test(`${g.id}: PGN replays legally to the known final position`, () => {
    const c = new Chess();
    const sans = pgnToSans(g.pgn);
    for (const s of sans) c.move(s);
    const f = FINAL[g.id];
    if (f.mate) {
      assert.ok(c.isCheckmate(), 'expected checkmate');
      assert.equal(c.history().at(-1), f.lastSan);
    } else assert.equal(c.fen(), f.fen);
  });
  test(`${g.id}: notes are keyed to real plies and quoted moves match`, () => {
    const c = new Chess();
    const sans = pgnToSans(g.pgn).map((s) => c.move(s).san);
    for (const [ply, text] of Object.entries(g.notes)) {
      const p = Number(ply);
      assert.ok(p >= 1 && p <= sans.length, `ply ${p} out of range`);
      // If a note starts with a move (e.g. "Nxb5! ..." or "...Bd5"), it must be the move at that ply.
      const m = text.match(/^(?:\.\.\.)?((?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?)(?=[!?\s:,.]|$)/);
      if (m) {
        const san = sans[p - 1];
        const q = m[1];
        assert.ok(san.replace(/[+#]/g, '') === q.replace(/[+#]/g, ''), `ply ${p}: note quotes ${q} but move is ${san}`);
      }
      // A note that names a numbered move ("16.Qb8+") must refer to an existing move.
    }
  });
}

test('pgnToSans strips headers, comments, variations, NAGs and results', () => {
  const s = pgnToSans('[Event "x"]\n1. e4 {best by test} e5 (1...c5 2.Nf3) 2. Nf3!? $1 Nc6 1-0');
  assert.deepEqual(s, ['e4', 'e5', 'Nf3', 'Nc6']);
});

// ---------- analysis ----------
test('SEE: pawn takes defended knight wins 2; queen takes defended pawn loses', () => {
  assert.equal(see(3, [1], [1]), 2);
  assert.equal(see(1, [9], [1]), -8);
  assert.equal(see(1, [3], []), 1);
  assert.equal(see(3, [3], [3]), 0); // NxN, NxN: even trade
  assert.equal(see(3, [3, 5], [3]), 3); // ...then RxN wins the piece
});

test('control map counts defence of own pieces and pawn diagonals', () => {
  const c = new Chess(); // start position
  const m = controlMap(c);
  assert.equal(m.e3.w.length, 2); // d2, f2 pawns
  assert.equal(m.f3.w.length, 3); // e2, g2 pawns, g1 knight
  assert.equal(m.e2.w.length, 4); // K, Q, B, N defend e2
  assert.equal(m.e4.w.length, 0);
  assert.equal(m.e4.b.length, 0);
});

test('hanging piece is detected', () => {
  // White knight e5 attacked by black queen e7, undefended.
  const c = new Chess('4k3/4q3/8/4N3/8/8/8/4K3 w - - 0 1');
  const s = pieceSafety(c).find((p) => p.sq === 'e5');
  assert.equal(s.status, 'hanging');
});

test('piece attacked by cheaper piece is "losing" even if defended', () => {
  // White knight on e5 defended by d4 pawn, attacked by black pawn f6.
  const c = new Chess('4k3/8/5p2/4N3/3P4/8/8/4K3 w - - 0 1');
  const s = pieceSafety(c).find((p) => p.sq === 'e5');
  assert.equal(s.status, 'losing');
});

test('absolute pin and skewer are found', () => {
  // Bb5 pins Nc6 to Ke8
  const c = new Chess('4k3/8/2n5/1B6/8/8/8/4K3 b - - 0 1');
  const pins = pinsAndSkewers(c);
  assert.ok(pins.some((p) => p.type === 'pin' && p.absolute && p.by === 'b5' && p.piece === 'c6' && p.behind === 'e8'));
  // Rook a1 skewers king a4 and queen a8
  const d = new Chess('q7/8/8/8/k7/8/8/R3K3 b - - 0 1');
  assert.ok(pinsAndSkewers(d).some((p) => p.type === 'skewer' && p.piece === 'a4' && p.behind === 'a8'));
});

test("threatsAgainst finds the opponent's mate threat (scholar's mate setup)", () => {
  const c = new Chess('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3');
  const t = threatsAgainst(c);
  assert.ok(t.some((x) => x.kind === 'mate' && x.san === 'Qxf7#'), JSON.stringify(t));
});

test('forcingMoves lists a free capture as winning', () => {
  const c = new Chess('4k3/4q3/8/4N3/8/8/8/4K3 b - - 0 1');
  const f = forcingMoves(c);
  assert.ok(f.some((m) => m.san === 'Qxe5+' && m.kind === 'win' && m.gain === 3));
});

test('outposts: d5 knight square in an Open Sicilian-like structure', () => {
  // White pawn e4, black pawns d6 e5 (c-pawn gone): d5 is a white outpost.
  const c = new Chess('4k3/pp3ppp/3p4/4p3/4P3/8/PPP2PPP/4K3 w - - 0 1');
  assert.ok(outposts(c, 'w').includes('d5'));
  assert.ok(!outposts(c, 'w').includes('f5')); // g7 pawn can kick it
});

test('pawn structure: isolated and passed pawns', () => {
  const c = new Chess('4k3/8/8/3P4/8/8/6PP/4K3 w - - 0 1');
  const p = pawnStructure(c);
  assert.ok(p.w.isolated.includes('d5'));
  assert.ok(p.w.passed.includes('d5'));
});

test('analyze runs on every position of every famous game', () => {
  for (const g of GAMES) {
    const c = new Chess();
    for (const s of pgnToSans(g.pgn)) {
      c.move(s);
      analyze(c);
    }
  }
});

// ---------- coach ----------
test('coach labels hanging the queen as a blunder and explains it', () => {
  // After 1.e4 e5 2.Qh5 Nc6 3.Bc4, Black plays ...Qg5?? hanging the queen? Use a cleaner case:
  const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
  const c = new Chess(fen);
  const move = c.move('Qg5'); // Nxg5 wins the queen
  const before = { lines: [{ score: { cp: 30 }, pv: ['b8c6'] }] };
  const after = { lines: [{ score: { cp: 900 }, pv: ['f3g5'] }] };
  const r = reviewMove({ fenBefore: fen, move, before, after });
  assert.equal(r.cls, 'blunder');
  assert.ok(r.reasons.join(' ').includes('queen on g5'), r.reasons.join(' | '));
  assert.ok(r.reasons.join(' ').includes('Nxg5'), r.reasons.join(' | '));
});

test('numberedLine formats from a black-to-move position', () => {
  assert.equal(numberedLine('8/8/8/8/8/8/8/8 b - - 0 12', ['Nf6', 'Bg5', 'Be7']), '12...Nf6 13.Bg5 Be7');
});

console.log(`${passed} tests passed${process.exitCode ? ', some FAILED' : ''}.`);
