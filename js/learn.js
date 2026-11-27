export const LEARN_HTML = `
<div class="learn">
  <div class="card hero">
    <h2>How strong players think</h2>
    <p>Grandmasters are not calculating everything. They run a <b>routine</b> on every move and they <b>see the board as a map of squares</b>: who controls what, which pieces are loose, where the king is weak. This app's board layers show you that map until you can see it yourself.</p>
  </div>

  <div class="card">
    <h3>1 · The move routine (do it every move)</h3>
    <ol class="steps">
      <li><b>What changed?</b> Your opponent's last move did something. What does it attack now? What did it stop defending? What line did it open? <span class="tag">Layer: Opponent's threats</span></li>
      <li><b>What are they threatening?</b> Imagine it's their move again. Would they capture something, check, or mate? If yes, deal with it, or make a bigger threat.</li>
      <li><b>Checks, captures, threats (CCT).</b> List <i>your</i> forcing moves first, in that order. Most tactics are found here. <span class="tag">Layer: Your chances</span></li>
      <li><b>Loose pieces drop off.</b> Any piece that isn't defended is a tactic waiting to happen, yours and theirs. <span class="tag">Layer: Piece safety</span></li>
      <li><b>No tactics? Make a plan.</b> Read the imbalances (below) and pick the plan they suggest. The default plan is: improve your worst piece.</li>
      <li><b>Candidate moves.</b> Pick 2-3 moves that fit, and look a few moves deep into each, starting with their most forcing replies.</li>
      <li><b>Blunder check.</b> Before releasing the piece: after this move, what are all their checks and captures?</li>
    </ol>
  </div>

  <div class="card">
    <h3>2 · Squares: the "boxes at stake"</h3>
    <p>Every square has an owner: the side that attacks it more times (a cheaper attacker counts for more). Your pieces want to stand on squares you own. A piece on a square the enemy owns can be won.</p>
    <ul>
      <li><b>The centre</b> (d4, d5, e4, e5): pieces in the centre reach both wings. Control it with pawns and pieces.</li>
      <li><b>Outposts</b>: a square in the enemy half that your pawn protects and no enemy pawn can ever attack. A knight there is often worth more than a rook. <span class="tag">Layer: Outposts &amp; holes</span></li>
      <li><b>Holes / weak squares</b>: the same thing in your camp, which the enemy can use. Every pawn move leaves squares behind that it can never guard again.</li>
      <li><b>Colour complexes</b>: if your fianchettoed dark-squared bishop is traded off, the dark squares near your king become weak (see Kasparov–Topalov, 8.Bh6).</li>
    </ul>
    <p class="muted small">On the board, hover any square to see exactly which pieces hit it.</p>
  </div>

  <div class="card">
    <h3>3 · Imbalances: how masters evaluate a position</h3>
    <p>Instead of "who's winning", ask <b>what is different</b> between the two sides. Each difference suggests a plan:</p>
    <table class="imb">
      <tr><th>Imbalance</th><th>If it favours you</th><th>If it favours them</th></tr>
      <tr><td>Material</td><td>Trade pieces, simplify</td><td>Seek activity, avoid trades</td></tr>
      <tr><td>Development / time</td><td>Open the position quickly</td><td>Keep it closed, catch up</td></tr>
      <tr><td>King safety</td><td>Bring pieces to their king</td><td>Defend first, trade attackers</td></tr>
      <tr><td>Space</td><td>Keep pieces on, restrict</td><td>Trade to free your game</td></tr>
      <tr><td>Pawn structure</td><td>Target their weak pawns</td><td>Activate pieces to compensate</td></tr>
      <tr><td>Passed pawn</td><td>Push it, supported</td><td>Blockade it (knight in front)</td></tr>
      <tr><td>Bishops vs knights</td><td>Bishops: open the game</td><td>Knights: keep it closed, find outposts</td></tr>
    </table>
    <p class="muted small">The "Imbalances → plan" item in the checklist and the "Position story" panel compute these for you.</p>
  </div>

  <div class="card">
    <h3>4 · Tactical patterns to recognise</h3>
    <div class="grid2">
      <div><b>Fork</b>: one piece attacks two. Knights are the classic forkers.</div>
      <div><b>Pin</b>: a piece can't move without exposing a more valuable one behind it. <span class="tag">Layer: Pins</span></div>
      <div><b>Skewer</b>: a reverse pin. The valuable piece in front must move and the one behind falls.</div>
      <div><b>Discovered attack</b>: moving one piece unmasks another's attack. A discovered check is the strongest kind.</div>
      <div><b>Deflection / decoy</b>: force a defender away (Morphy's 16.Qb8+!).</div>
      <div><b>Overloaded piece</b>: one defender guarding two things can't do both.</div>
      <div><b>Back-rank mate</b>: a king trapped behind its own pawns.</div>
      <div><b>Removing the guard</b>: capture or chase the piece that defends the key square.</div>
    </div>
  </div>

  <div class="card">
    <h3>5 · How to train with this app</h3>
    <ol>
      <li>Play at a level where you win about half your games. Keep the <b>Piece safety</b> and <b>Opponent's threats</b> layers on until you stop hanging pieces.</li>
      <li>After every <span class="badge mistake">? Mistake</span> or <span class="badge blunder">?? Blunder</span>, read the coach's reason, take the move back and find the better move yourself.</li>
      <li>Then turn the layers <i>off</i> and try to see the same things unaided. Hover squares to check yourself.</li>
      <li>In <b>Master Games</b>, use <b>Guess the move</b>. Before each guess, run the routine. When you miss, compare: what did the master's move do that yours didn't?</li>
      <li>Paste your own games (PGN from lichess/chess.com) into Master Games and step through them with the layers on.</li>
    </ol>
  </div>
</div>`;
