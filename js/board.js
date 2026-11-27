// Interactive board: click or drag to move, with overlay layers for
// square control, piece safety, arrows and markers.
import { FILES } from './analysis.js';

const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

export class Board {
  /**
   * opts.onMove(from, to, promotion) -> boolean (true if accepted)
   * opts.canDrag(sq) -> boolean
   * opts.legalTargets(sq) -> [sq]
   * opts.onHover(sq|null)
   */
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.orientation = 'w';
    this.position = {};
    this.overlays = {};
    this.selected = null;
    this.lastMove = null;
    this.check = null;
    root.classList.add('board');
    root.innerHTML = `<div class="squares"></div><svg class="arrows" viewBox="0 0 8 8" preserveAspectRatio="none">
      <defs>${['best', 'threat', 'opp', 'pin', 'hint', 'master'].map((c) => `<marker id="ah-${c}" class="ah ah-${c}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>`).join('')}</defs>
      <g class="layer"></g></svg><div class="promo hidden"></div>`;
    this.sqEl = root.querySelector('.squares');
    this.arrowEl = root.querySelector('.arrows .layer');
    this.promoEl = root.querySelector('.promo');
    this._bindPointer();
  }

  setOrientation(c) {
    this.orientation = c;
    this.render();
  }

  /** chess: chess.js instance */
  setPosition(chess, { lastMove = null } = {}) {
    this.position = {};
    for (const row of chess.board()) for (const p of row) if (p) this.position[p.square] = p;
    this.lastMove = lastMove;
    this.check = null;
    if (chess.inCheck()) {
      const k = Object.values(this.position).find((p) => p.type === 'k' && p.color === chess.turn());
      this.check = k && k.square;
    }
    this.selected = null;
    this.render();
  }

  setOverlays(o) {
    this.overlays = o || {};
    this.render();
  }

  squares() {
    const out = [];
    const ranks = this.orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    const files = this.orientation === 'w' ? [...FILES] : [...FILES].reverse();
    for (const r of ranks) for (const f of files) out.push(f + r);
    return out;
  }

  coords(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]);
    return this.orientation === 'w' ? { x: f, y: 8 - r } : { x: 7 - f, y: r - 1 };
  }

  render() {
    const o = this.overlays;
    const targets = this.selected ? this.opts.legalTargets(this.selected) : [];
    const html = [];
    this.squares().forEach((sq, i) => {
      const f = FILES.indexOf(sq[0]);
      const r = Number(sq[1]);
      const light = (f + r) % 2 === 1;
      const cls = ['sq', light ? 'light' : 'dark'];
      if (this.lastMove && (sq === this.lastMove.from || sq === this.lastMove.to)) cls.push('last');
      if (sq === this.selected) cls.push('sel');
      if (sq === this.check) cls.push('check');
      const p = this.position[sq];
      let inner = '';
      const heat = o.heat && o.heat[sq];
      if (heat) inner += `<div class="heat" style="background:${heat.color}"></div>`;
      if (o.zone && o.zone[sq]) inner += `<div class="zone ${o.zone[sq]}"></div>`;
      if (o.marks && o.marks[sq]) inner += `<div class="mark ${o.marks[sq]}"></div>`;
      if (o.rings && o.rings[sq]) inner += `<div class="ring ${o.rings[sq]}"></div>`;
      if (p) inner += `<div class="piece ${p.color === 'w' ? 'white' : 'black'}" data-sq="${sq}">${GLYPH[p.type]}</div>`;
      if (targets.includes(sq)) inner += `<div class="${p ? 'cap' : 'dot'}"></div>`;
      if (heat && heat.label) inner += `<div class="count">${heat.label}</div>`;
      const col = i % 8;
      const row = Math.floor(i / 8);
      if (col === 0) inner += `<div class="coord rank">${r}</div>`;
      if (row === 7) inner += `<div class="coord file">${sq[0]}</div>`;
      html.push(`<div class="${cls.join(' ')}" data-sq="${sq}">${inner}</div>`);
    });
    this.sqEl.innerHTML = html.join('');
    this._renderArrows();
  }

  _renderArrows() {
    const arrows = this.overlays.arrows || [];
    const lines = this.overlays.lines || [];
    let svg = '';
    for (const l of lines) {
      const a = this.coords(l.from);
      const b = this.coords(l.to);
      svg += `<line class="ln ${l.cls}" x1="${a.x + 0.5}" y1="${a.y + 0.5}" x2="${b.x + 0.5}" y2="${b.y + 0.5}"/>`;
    }
    for (const ar of arrows) {
      const a = this.coords(ar.from);
      const b = this.coords(ar.to);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const shorten = 0.32;
      const x2 = b.x + 0.5 - (dx / len) * shorten;
      const y2 = b.y + 0.5 - (dy / len) * shorten;
      svg += `<line class="arrow ${ar.cls}" x1="${a.x + 0.5}" y1="${a.y + 0.5}" x2="${x2}" y2="${y2}" marker-end="url(#ah-${ar.cls})"/>`;
    }
    this.arrowEl.innerHTML = svg;
  }

  _sqFromPoint(x, y) {
    const rect = this.sqEl.getBoundingClientRect();
    const cx = Math.floor(((x - rect.left) / rect.width) * 8);
    const cy = Math.floor(((y - rect.top) / rect.height) * 8);
    if (cx < 0 || cx > 7 || cy < 0 || cy > 7) return null;
    return this.squares()[cy * 8 + cx];
  }

  _bindPointer() {
    let drag = null;
    this.sqEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const sq = this._sqFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      // Touch screens have no hover: tapping a square also shows its info.
      if (e.pointerType !== 'mouse' && this.opts.onHover) this.opts.onHover(sq);
      if (this.selected && sq !== this.selected && this.opts.legalTargets(this.selected).includes(sq)) {
        const from = this.selected;
        this.selected = null;
        this._tryMove(from, sq);
        return;
      }
      if (this.position[sq] && this.opts.canDrag(sq)) {
        e.preventDefault();
        this.selected = sq;
        this.render();
        const pieceEl = this.sqEl.querySelector(`.piece[data-sq="${sq}"]`);
        const ghost = pieceEl.cloneNode(true);
        ghost.classList.add('ghost');
        const size = pieceEl.getBoundingClientRect().width;
        ghost.style.width = ghost.style.height = size + 'px';
        ghost.style.fontSize = getComputedStyle(pieceEl).fontSize;
        drag = { from: sq, ghost, pieceEl, moved: false, x0: e.clientX, y0: e.clientY, size };
        this.sqEl.setPointerCapture(e.pointerId);
      } else {
        this.selected = null;
        this.render();
      }
    });
    this.sqEl.addEventListener('pointermove', (e) => {
      if (drag) {
        if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) {
          drag.moved = true;
          document.body.appendChild(drag.ghost);
          const el = this.sqEl.querySelector(`.piece[data-sq="${drag.from}"]`);
          if (el) el.classList.add('lifted');
        }
        if (drag.moved) {
          drag.ghost.style.left = e.clientX - drag.size / 2 + 'px';
          drag.ghost.style.top = e.clientY - drag.size / 2 + 'px';
        }
      }
      const sq = this._sqFromPoint(e.clientX, e.clientY);
      if (sq !== this._hover) {
        this._hover = sq;
        this.opts.onHover && this.opts.onHover(sq);
      }
    });
    this.sqEl.addEventListener('pointerleave', () => {
      if (!drag) {
        this._hover = null;
        this.opts.onHover && this.opts.onHover(null);
      }
    });
    const end = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      d.ghost.remove();
      const to = this._sqFromPoint(e.clientX, e.clientY);
      if (!d.moved && (!to || to === d.from)) return; // click: keep selection
      if (to && to !== d.from && this.opts.legalTargets(d.from).includes(to)) {
        this.selected = null;
        this._tryMove(d.from, to);
      } else {
        this.render();
      }
    };
    this.sqEl.addEventListener('pointerup', end);
    this.sqEl.addEventListener('pointercancel', end);
  }

  async _tryMove(from, to) {
    const p = this.position[from];
    let promotion;
    if (p && p.type === 'p' && (to[1] === '8' || to[1] === '1')) {
      promotion = await this._askPromotion(p.color);
      if (!promotion) {
        this.render();
        return;
      }
    }
    const ok = this.opts.onMove(from, to, promotion);
    if (!ok) this.render();
  }

  _askPromotion(color) {
    return new Promise((resolve) => {
      this.promoEl.innerHTML = `<div class="promo-box"><p>Promote to</p>${['q', 'r', 'b', 'n']
        .map((t) => `<button data-t="${t}" class="piece ${color === 'w' ? 'white' : 'black'}">${GLYPH[t]}</button>`)
        .join('')}<button class="cancel" data-t="">✕</button></div>`;
      this.promoEl.classList.remove('hidden');
      this.promoEl.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        this.promoEl.classList.add('hidden');
        resolve(b.dataset.t || null);
      };
    });
  }
}
