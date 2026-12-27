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
  3: 46,
  4: 36,
  5: 30,
};

function flatTopHexPoints(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    pts.push(`${(cx + size * Math.cos(angle)).toFixed(2)},${(cy + size * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function diamondPoints(cx, cy, r) {
  return `${cx.toFixed(2)},${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)},${cy.toFixed(2)} ${cx.toFixed(2)},${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)},${cy.toFixed(2)}`;
}

export class BoardRenderer {
  constructor(svg, { onHexClick } = {}) {
    this.svg = svg;
    this.onHexClick = onHexClick;
    this.hexSize = 36;
    this.drawSize = 33.8;
    this.positions = new Map();
    this.tileNodes = new Map();
    this.currentRadius = null;

    this.svg.innerHTML = '';
    this.svg.appendChild(this._buildDefs());

    this.layers = {
      tray: el('g', { id: 'layer-tray' }),
      grid: el('g', { id: 'layer-grid' }),
      links: el('g', { id: 'layer-links' }),
      stones: el('g', { id: 'layer-stones' }),
      labels: el('g', { id: 'layer-labels' }),
      fx: el('g', { id: 'layer-fx' }),
    };

    this.svg.append(
      this.layers.tray,
      this.layers.grid,
      this.layers.links,
      this.layers.stones,
      this.layers.labels,
      this.layers.fx
    );
  }

  _buildDefs() {
    const defs = el('defs');

    const mkGrad = (id, x1, y1, x2, y2, stops, userSpace = false) => {
      const attrs = { id, x1, y1, x2, y2 };
      if (userSpace) attrs.gradientUnits = 'userSpaceOnUse';
      const g = el('linearGradient', attrs);
      for (const [offset, color] of stops) {
        g.appendChild(el('stop', { offset, 'stop-color': color }));
      }
      return g;
    };

    defs.append(
      mkGrad('grad-tray', '0%', '0%', '100%', '100%', [
        ['0%', '#1E2220'],
        ['100%', '#141715'],
      ]),
      mkGrad('grad-empty', '0%', '0%', '0%', '100%', [
        ['0%', '#262B28'],
        ['100%', '#1F2421'],
      ]),
      mkGrad('grad-p1', '-260', '-260', '260', '260', [
        ['0%', '#EE6747'],
        ['100%', '#C2391E'],
      ], true),
      mkGrad('grad-p2', '-260', '-260', '260', '260', [
        ['0%', '#3AC3AA'],
        ['100%', '#1C8774'],
      ], true)
    );

    const filter = el('filter', {
      id: 'tray-shadow',
      x: '-12%',
      y: '-12%',
      width: '124%',
      height: '128%',
    });
    filter.appendChild(
      el('feDropShadow', {
        dx: '0',
        dy: '14',
        stdDeviation: '18',
        'flood-color': '#000000',
        'flood-opacity': '0.45',
      })
    );
    defs.appendChild(filter);

    return defs;
  }

  initBoard(state) {
    this.currentRadius = state.radius;
    this.hexSize = HEX_SIZE_BY_RADIUS[state.radius] || 35;
    const drawSize = this.hexSize * 0.945;
    this.drawSize = drawSize;
    this.positions.clear();
    this.tileNodes.clear();

    this.layers.tray.innerHTML = '';
    this.layers.grid.innerHTML = '';
    this.layers.links.innerHTML = '';
    this.layers.stones.innerHTML = '';
    this.layers.labels.innerHTML = '';
    this.layers.fx.innerHTML = '';

    // Compute exact board bounds for outer carved hexagonal plinth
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

    // Match userSpaceOnUse glaze gradients to actual board dimensions
    for (const id of ['grad-p1', 'grad-p2']) {
      const grad = this.svg.querySelector(`#${id}`);
      if (grad) {
        grad.setAttribute('x1', minX.toFixed(1));
        grad.setAttribute('y1', minY.toFixed(1));
        grad.setAttribute('x2', maxX.toFixed(1));
        grad.setAttribute('y2', maxY.toFixed(1));
      }
    }

    // Regular pointy-top board fits cleanly inside a flat-top outer hexagonal plinth
    const trayRadius = maxX + this.hexSize * 0.72;
    const trayPad = trayRadius * 0.08;
    const vbHalfW = trayRadius + trayPad;
    const vbHalfH = trayRadius * (SQRT3 / 2) + trayPad;
    this.svg.setAttribute(
      'viewBox',
      `${(-vbHalfW).toFixed(1)} ${(-vbHalfH).toFixed(1)} ${(vbHalfW * 2).toFixed(1)} ${(vbHalfH * 2).toFixed(1)}`
    );

    this.layers.tray.append(
      el('polygon', {
        class: 'tray-outer',
        points: flatTopHexPoints(0, 0, trayRadius),
        filter: 'url(#tray-shadow)',
      }),
      el('polygon', {
        class: 'tray-inner',
        points: flatTopHexPoints(0, 0, trayRadius - 8),
      })
    );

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

      const preview = el('polygon', {
        class: 'preview-stone',
        points: diamondPoints(pos.x, pos.y, drawSize * 0.24),
        fill: '#EC6242',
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

  render(state, areasInfo, { interactive = false } = {}) {
    if (this.currentRadius !== state.radius) {
      this.initBoard(state);
    }

    const previewColor = state.currentPlayer === 1 ? '#EC6242' : '#39C0A8';

    // 1. Update hex tiles (pure color/opacity transitions, zero scale shake)
    for (const [key, owner] of state.cells.entries()) {
      const node = this.tileNodes.get(key);
      if (!node) continue;

      const isLegal = interactive && state.phase === 'prep' && owner === null && isLegalPlacement(state, key);

      node.group.classList.toggle('is-p1', owner === 1);
      node.group.classList.toggle('is-p2', owner === 2);
      node.group.classList.toggle('is-legal', isLegal);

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

    // 2. Seamless ceramic islands: exact flat-edge bridges + triple-junction filler triangles
    this.layers.links.innerHTML = '';
    const linkWidth = this.drawSize * 1.015;
    const drawnPairs = new Set();
    const drawnTriples = new Set();

    for (const [key, owner] of state.cells.entries()) {
      if (owner === null) continue;
      const pA = this.positions.get(key);
      const neighbors = state.neighborMap.get(key);
      const fillUrl = `url(#grad-p${owner})`;

      for (let i = 0; i < neighbors.length; i++) {
        const nKey = neighbors[i];
        if (state.cells.get(nKey) !== owner) continue;
        const pairId = key < nKey ? `${key}|${nKey}` : `${nKey}|${key}`;
        if (!drawnPairs.has(pairId)) {
          drawnPairs.add(pairId);
          const pB = this.positions.get(nKey);
          this.layers.links.appendChild(
            el('line', {
              class: `area-link is-p${owner}`,
              x1: pA.x.toFixed(2),
              y1: pA.y.toFixed(2),
              x2: pB.x.toFixed(2),
              y2: pB.y.toFixed(2),
              stroke: fillUrl,
              'stroke-width': linkWidth.toFixed(2),
            })
          );
        }

        // Fill triple-junction Y-holes for every mutually adjacent same-owner triangle
        const nNeighbors = state.neighborMap.get(nKey);
        for (let j = i + 1; j < neighbors.length; j++) {
          const mKey = neighbors[j];
          if (state.cells.get(mKey) !== owner) continue;
          if (!nNeighbors.includes(mKey)) continue;
          const sorted = [key, nKey, mKey].sort();
          const triId = `${sorted[0]}|${sorted[1]}|${sorted[2]}`;
          if (drawnTriples.has(triId)) continue;
          drawnTriples.add(triId);

          const pB = this.positions.get(nKey);
          const pC = this.positions.get(mKey);
          this.layers.links.appendChild(
            el('polygon', {
              class: `area-tri is-p${owner}`,
              points: `${pA.x.toFixed(2)},${pA.y.toFixed(2)} ${pB.x.toFixed(2)},${pB.y.toFixed(2)} ${pC.x.toFixed(2)},${pC.y.toFixed(2)}`,
              fill: fillUrl,
            })
          );
        }
      }
    }

    // 3. Carved diamond pips on initial seed placements
    this.layers.stones.innerHTML = '';
    const outerR = Math.max(4.6, this.drawSize * 0.21);
    const innerR = Math.max(1.8, this.drawSize * 0.085);
    for (const key of state.seedKeys) {
      const owner = state.cells.get(key);
      if (owner === null) continue;
      const pos = this.positions.get(key);
      const g = el('g');
      g.append(
        el('polygon', {
          class: 'seed-diamond',
          points: diamondPoints(pos.x, pos.y, outerR),
        }),
        el('circle', {
          class: `seed-core is-p${owner}`,
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: innerR.toFixed(2),
        })
      );
      this.layers.stones.appendChild(g);
    }

    // 4. Minimalist circular area-size badges (shown for areas >= 2, or all when finished)
    this.layers.labels.innerHTML = '';
    if (areasInfo && areasInfo.areas.length > 0) {
      const fontSize = state.radius === 5 ? 9.5 : 10.6;
      const r = state.radius === 5 ? 9 : 10;
      for (const area of areasInfo.areas) {
        if (area.size < 2 && state.phase !== 'finished') continue;
        const pos = this.positions.get(area.labelKey);
        if (!pos) continue;
        const isSeed = state.seedKeys.has(area.labelKey);
        const offsetY = isSeed ? -this.drawSize * 0.36 : 0;

        const labelText = String(area.size);
        const badgeR = labelText.length >= 2 ? r + 1.5 : r;

        const g = el('g', { class: 'area-badge' });
        g.append(
          el('circle', {
            class: `area-badge-bg is-p${area.owner}`,
            cx: pos.x.toFixed(2),
            cy: (pos.y + offsetY).toFixed(2),
            r: badgeR.toFixed(2),
          }),
          Object.assign(
            el('text', {
              class: 'area-badge-text',
              x: pos.x.toFixed(2),
              y: (pos.y + offsetY + 0.3).toFixed(2),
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

  /**
   * Calm, motionless clash cue along the exact shared hex edge.
   * No floating text notifications, no rings, no bounce/shake.
   */
  playEventFX(event, { fastMode = false } = {}) {
    if (!event || fastMode || event.type !== 'clash') return;

    while (this.layers.fx.childElementCount > 6) {
      this.layers.fx.removeChild(this.layers.fx.firstChild);
    }

    const pA = this.positions.get(event.fromKey);
    const pB = this.positions.get(event.toKey);
    if (!pA || !pB) return;

    const midX = (pA.x + pB.x) / 2;
    const midY = (pA.y + pB.y) / 2;
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    // Unit tangent perpendicular to center-to-center vector (exact shared edge direction)
    const tx = -dy / len;
    const ty = dx / len;
    const halfEdge = this.drawSize * 0.44;

    const line = el('line', {
      class: `fx-edge-spark is-p${event.pointWinner}`,
      x1: (midX - tx * halfEdge).toFixed(2),
      y1: (midY - ty * halfEdge).toFixed(2),
      x2: (midX + tx * halfEdge).toFixed(2),
      y2: (midY + ty * halfEdge).toFixed(2),
    });

    this.layers.fx.appendChild(line);
    setTimeout(() => line.remove(), 340);
  }
}
