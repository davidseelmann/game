import { hexPolygonPoints, hexToPixel, SQRT3 } from './hex.js';
import { isLegalPlacement } from './engine.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

const HEX_SIZE_BY_RADIUS = {
  3: 44,
  4: 35,
  5: 29,
};

export class BoardRenderer {
  constructor(svg, { onHexClick } = {}) {
    this.svg = svg;
    this.onHexClick = onHexClick;
    this.hexSize = 35;
    this.positions = new Map();
    this.tileNodes = new Map();
    this.lastFreshKey = null;

    this.layers = {
      grid: el('g', { id: 'layer-grid' }),
      links: el('g', { id: 'layer-links' }),
      stones: el('g', { id: 'layer-stones' }),
      labels: el('g', { id: 'layer-labels' }),
      fx: el('g', { id: 'layer-fx' }),
    };

    this.svg.innerHTML = '';
    this.svg.append(
      this.layers.grid,
      this.layers.links,
      this.layers.stones,
      this.layers.labels,
      this.layers.fx
    );

    this.currentRadius = null;
  }

  initBoard(state) {
    this.currentRadius = state.radius;
    this.hexSize = HEX_SIZE_BY_RADIUS[state.radius] || 34;
    const drawSize = this.hexSize * 0.94;
    this.drawSize = drawSize;
    this.positions.clear();
    this.tileNodes.clear();
    this.lastFreshKey = null;

    this.layers.grid.innerHTML = '';
    this.layers.links.innerHTML = '';
    this.layers.stones.innerHTML = '';
    this.layers.labels.innerHTML = '';
    this.layers.fx.innerHTML = '';

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const c of state.coords) {
      const pos = hexToPixel(c.q, c.r, this.hexSize);
      this.positions.set(c.key, pos);
      const halfW = (SQRT3 / 2) * this.hexSize;
      minX = Math.min(minX, pos.x - halfW);
      maxX = Math.max(maxX, pos.x + halfW);
      minY = Math.min(minY, pos.y - this.hexSize);
      maxY = Math.max(maxY, pos.y + this.hexSize);
    }

    const pad = 26;
    const vbX = minX - pad;
    const vbY = minY - pad;
    const vbW = maxX - minX + pad * 2;
    const vbH = maxY - minY + pad * 2;
    this.svg.setAttribute('viewBox', `${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`);

    for (const c of state.coords) {
      const pos = this.positions.get(c.key);
      const group = el('g', {
        class: 'hex-cell',
        'data-key': c.key,
        role: 'button',
        tabindex: '-1',
        'aria-label': `Hex ${c.q}, ${c.r}`,
      });

      const poly = el('polygon', {
        class: 'hex-poly',
        points: hexPolygonPoints(pos.x, pos.y, drawSize),
      });

      const preview = el('circle', {
        class: 'preview-stone',
        cx: pos.x.toFixed(2),
        cy: pos.y.toFixed(2),
        r: (drawSize * 0.34).toFixed(2),
        fill: '#D84A34',
      });

      group.append(poly, preview);
      group.addEventListener('click', () => {
        if (typeof this.onHexClick === 'function') {
          this.onHexClick(c.key);
        }
      });

      this.layers.grid.appendChild(group);
      this.tileNodes.set(c.key, { group, poly, preview });
    }
  }

  render(state, areasInfo, { freshKey = null, interactive = false } = {}) {
    if (this.currentRadius !== state.radius) {
      this.initBoard(state);
    }

    const previewColor = state.currentPlayer === 1 ? '#D84A34' : '#1A7585';

    // 1. Update grid tiles
    for (const [key, owner] of state.cells.entries()) {
      const node = this.tileNodes.get(key);
      if (!node) continue;

      const isLegal = interactive && state.phase === 'prep' && owner === null && isLegalPlacement(state, key);

      node.group.classList.toggle('is-p1', owner === 1);
      node.group.classList.toggle('is-p2', owner === 2);
      node.group.classList.toggle('is-legal', isLegal);

      if (freshKey && key === freshKey) {
        node.group.classList.remove('is-fresh');
        // Force reflow for replayable pop animation
        void node.group.offsetWidth;
        node.group.classList.add('is-fresh');
      } else if (freshKey !== key) {
        node.group.classList.remove('is-fresh');
      }

      node.preview.setAttribute('fill', previewColor);
      node.group.setAttribute(
        'aria-label',
        owner === 1
          ? `Hex ${key}, Player 1`
          : owner === 2
            ? `Hex ${key}, Player 2`
            : `Hex ${key}, empty`
      );
    }

    // 2. Draw thick rounded bridges linking adjacent same-owner hexes
    this.layers.links.innerHTML = '';
    const linkWidth = Math.max(10, this.drawSize * 0.72);
    const drawnPairs = new Set();

    for (const [key, owner] of state.cells.entries()) {
      if (owner === null) continue;
      const pA = this.positions.get(key);
      const neighbors = state.neighborMap.get(key);
      for (let i = 0; i < neighbors.length; i++) {
        const nKey = neighbors[i];
        if (state.cells.get(nKey) !== owner) continue;
        const pairId = key < nKey ? `${key}|${nKey}` : `${nKey}|${key}`;
        if (drawnPairs.has(pairId)) continue;
        drawnPairs.add(pairId);

        const pB = this.positions.get(nKey);
        this.layers.links.appendChild(
          el('line', {
            class: `area-link is-p${owner}`,
            x1: pA.x.toFixed(2),
            y1: pA.y.toFixed(2),
            x2: pB.x.toFixed(2),
            y2: pB.y.toFixed(2),
            'stroke-width': linkWidth.toFixed(2),
          })
        );
      }
    }

    // 3. Subtle marker rings for original seed placements
    this.layers.stones.innerHTML = '';
    const outerR = Math.max(4.5, this.drawSize * 0.22);
    const innerR = Math.max(2.2, this.drawSize * 0.11);
    for (const key of state.seedKeys) {
      const owner = state.cells.get(key);
      if (owner === null) continue;
      const pos = this.positions.get(key);
      const g = el('g', { class: 'seed-marker' });
      g.append(
        el('circle', {
          class: 'seed-marker-outer',
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: outerR.toFixed(2),
        }),
        el('circle', {
          class: `seed-marker-inner is-p${owner}`,
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: innerR.toFixed(2),
        })
      );
      this.layers.stones.appendChild(g);
    }

    // 4. Connected area size badges (shown for areas >= 2 during prep/fighting, all areas when finished)
    this.layers.labels.innerHTML = '';
    if (areasInfo && areasInfo.areas.length > 0) {
      const fontSize = state.radius === 5 ? 9.5 : 10.8;
      for (const area of areasInfo.areas) {
        if (area.size < 2 && state.phase !== 'finished') continue;
        const pos = this.positions.get(area.labelKey);
        if (!pos) continue;
        const labelText = String(area.size);
        const pillW = Math.max(20, labelText.length * 7.2 + 10);
        const pillH = state.radius === 5 ? 16 : 18;
        const isSeed = state.seedKeys.has(area.labelKey);
        const offsetY = isSeed ? -this.drawSize * 0.34 : 0;

        const g = el('g', { class: 'area-badge' });
        g.append(
          el('rect', {
            class: `area-badge-bg is-p${area.owner}`,
            x: (pos.x - pillW / 2).toFixed(2),
            y: (pos.y + offsetY - pillH / 2).toFixed(2),
            width: pillW.toFixed(2),
            height: pillH.toFixed(2),
            rx: (pillH / 2).toFixed(2),
          }),
          Object.assign(
            el('text', {
              class: 'area-badge-text',
              x: pos.x.toFixed(2),
              y: (pos.y + offsetY).toFixed(2),
              style: `font-size: ${fontSize}px`,
            }),
            { textContent: labelText }
          )
        );
        this.layers.labels.appendChild(g);
      }
    }
  }

  clearFX() {
    this.layers.fx.innerHTML = '';
  }

  playEventFX(event, { fastMode = false } = {}) {
    if (!event) return;
    if (fastMode) return;

    // Keep FX layer light so rapid ticks stay buttery smooth
    while (this.layers.fx.childElementCount > 10) {
      this.layers.fx.removeChild(this.layers.fx.firstChild);
    }

    const fromPos = this.positions.get(event.fromKey);
    const toPos = this.positions.get(event.toKey);

    if (event.type === 'expand' && toPos) {
      const ring = el('circle', {
        class: 'fx-expand-ring',
        cx: toPos.x.toFixed(2),
        cy: toPos.y.toFixed(2),
        r: (this.drawSize * 0.6).toFixed(2),
      });
      this.layers.fx.appendChild(ring);
      setTimeout(() => ring.remove(), 460);

      if (event.merged) {
        const float = this._createFloatPill(toPos.x, toPos.y - 6, 'MERGE', event.player);
        this.layers.fx.appendChild(float);
        setTimeout(() => float.remove(), 920);
      }
      return;
    }

    if (event.type === 'self' && toPos) {
      const dot = el('circle', {
        class: 'fx-self-dot',
        cx: toPos.x.toFixed(2),
        cy: toPos.y.toFixed(2),
        r: '4',
      });
      this.layers.fx.appendChild(dot);
      setTimeout(() => dot.remove(), 360);
      return;
    }

    if (event.type === 'clash' && fromPos && toPos) {
      const g = el('g');

      // Highlight winning area perimeter briefly
      const winCells = event.pointWinner === event.player ? event.attackerAreaCells : event.defenderAreaCells;
      if (winCells && winCells.length <= 40) {
        for (let i = 0; i < winCells.length; i++) {
          const p = this.positions.get(winCells[i]);
          if (!p) continue;
          g.appendChild(
            el('polygon', {
              class: `fx-highlight is-win-p${event.pointWinner}`,
              points: hexPolygonPoints(p.x, p.y, this.drawSize * 0.92),
            })
          );
        }
      }

      // Line between clashing hexes
      g.appendChild(
        el('line', {
          class: 'fx-clash-line',
          x1: fromPos.x.toFixed(2),
          y1: fromPos.y.toFixed(2),
          x2: toPos.x.toFixed(2),
          y2: toPos.y.toFixed(2),
        })
      );

      const midX = (fromPos.x + toPos.x) / 2;
      const midY = (fromPos.y + toPos.y) / 2;

      g.appendChild(
        el('circle', {
          class: 'fx-clash-ring',
          cx: midX.toFixed(2),
          cy: midY.toFixed(2),
          r: (this.drawSize * 0.55).toFixed(2),
        })
      );

      const text = event.isTieWin
        ? `+1 (${event.attackerSize}=${event.defenderSize})`
        : `+1 (${event.attackerSize}v${event.defenderSize})`;
      g.appendChild(this._createFloatPill(midX, midY - 6, text, event.pointWinner));

      this.layers.fx.appendChild(g);
      setTimeout(() => g.remove(), 950);
    }
  }

  _createFloatPill(x, y, text, player) {
    const w = Math.max(46, text.length * 7.1 + 14);
    const h = 21;
    const g = el('g', { class: 'fx-float' });
    g.append(
      el('rect', {
        class: `fx-float-pill is-p${player}`,
        x: (x - w / 2).toFixed(2),
        y: (y - h / 2).toFixed(2),
        width: w.toFixed(2),
        height: h.toFixed(2),
        rx: (h / 2).toFixed(2),
      }),
      Object.assign(
        el('text', {
          class: 'fx-float-text',
          x: x.toFixed(2),
          y: y.toFixed(2),
        }),
        { textContent: text }
      )
    );
    return g;
  }
}
