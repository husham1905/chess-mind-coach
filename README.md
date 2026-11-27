# ♞ Chess Mind Coach

Play chess against Stockfish while a coach shows you **how strong players see the board**: who controls each square, which pieces are loose, what your opponent is threatening, and why your move was good or bad. Then study famous master games and try to guess their moves.

## Run it

```bash
npm install   # only needed for the tests; the app's libraries are already in vendor/
npm start     # then open http://localhost:8080
npm test      # rules / analysis / famous-game checks
```

It has to be served over http (ES modules, Web Workers and WASM don't load from `file://`). `python3 -m http.server 8080` works too.

## What's inside

**Play & Learn tab**
- Play White, Black or a random colour against Stockfish at strength 0–20. Supports take back, hint (two steps: which piece, then the move), flip and copy PGN.
- **Board layers** (toggle one at a time while learning):
  - *Square control*: green squares are yours, red are the opponent's, and `2:1` = your attackers : theirs. Hover any square for the exact pieces.
  - *Piece safety*: hanging, losing-if-taken, loose, and enemy pieces you can win.
  - *Opponent's threats* / *Your chances*: arrows for checks, captures that win material, and mate threats.
  - *Pins & skewers*, *King danger zone*, *Outposts & holes*, *Engine best move*.
- **Thinking checklist** before each of your moves covers what changed, their threats, your pieces in danger, checks/captures/threats, imbalances leading to a plan, and a blunder check.
- **Coach** after each of your moves gives a Best/Excellent/Good/Inaccuracy/Mistake/Blunder label based on win-chance loss, plus *reasons* computed from the position: what it left hanging, the refutation, the better move with the engine line, and what your move did well. Your opponent's moves get an "idea" explanation too. Includes an evaluation graph.

**Master Games tab**
- Six annotated classics: Opera Game, Immortal, Evergreen, Game of the Century, Kasparov–Topalov 1999, Fischer–Spassky G6 1972. Each has a theme, the patterns to learn, and move-by-move notes.
- **Guess the move**: play the master's side. You'll see whether you matched, and an engine comparison when you didn't.
- **Position story**: the imbalances for the side to move.
- Paste any PGN (e.g. your own lichess/chess.com games) to step through it with all the layers.

**How Masters Think tab**: the move routine, square control, the imbalances table, tactical patterns, and a training plan.

## Files

| Path | What |
|---|---|
| `js/analysis.js` | Square control, static exchange evaluation, piece safety, threats, pins/skewers, pawn structure, outposts, king safety, imbalance notes |
| `js/coach.js` | Move classification and human-readable explanations |
| `js/engine.js` | Stockfish UCI wrapper (priority queue, live analysis) |
| `js/board.js` | Board UI, drag/click moves, promotion, overlay layers |
| `js/games.js` | Famous games + notes, PGN parser |
| `js/app.js` | App wiring |
| `vendor/` | chess.js 1.4 (BSD-2), Stockfish 19 lite single-threaded WASM (GPL-3) |

Caveats: piece-safety and "winning capture" labels use a quick static exchange count (it ignores pins and x-rays), so treat them as prompts to look, not verdicts. The engine numbers are the authority.
