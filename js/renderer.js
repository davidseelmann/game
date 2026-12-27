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

function flatTopHexVertices(cx, cy, size) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i);
    pts.push({ x: cx + size * Math.cos(angle), y: cy + size * Math.sin(angle) });
  }
  return pts;
}

function diamondPoints(cx, cy, r) {
  return `${cx.toFixed(2)},${(cy - r).toFixed(2)} ${(cx + r).toFixed(2)},${cy.toFixed(2)} ${cx.toFixed(2)},${(cy + r).toFixed(2)} ${(cx - r).toFixed(2)},${cy.toFixed(2)}`;
}

function starburstPoints(cx, cy, outerR, innerR, spikes = 8) {
  const pts = [];
  const step = Math.PI / spikes;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = i * step - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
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
      mkGrad('grad-wood-outer', '0%', '0%', '0%', '100%', [
        ['0%', '#A96732'],
        ['48%', '#7E451B'],
        ['100%', '#562B0E'],
      ]),
      mkGrad('grad-wood-lip', '0%', '0%', '0%', '100%', [
        ['0%', '#4A240B'],
        ['100%', '#2B1305'],
      ]),
      mkGrad('grad-arena-bed', '0%', '0%', '0%', '100%', [
        ['0%', '#1C2E4F'],
        ['100%', '#101B33'],
      ]),
      mkGrad('grad-empty', '0%', '0%', '0%', '100%', [
        ['0%', '#435C85'],
        ['55%', '#31476B'],
        ['100%', '#233554'],
      ]),
      mkGrad('grad-p1', '-260', '-260', '260', '260', [
        ['0%', '#FF9457'],
        ['48%', '#FF4B2B'],
        ['100%', '#D42213'],
      ], true),
      mkGrad('grad-p2', '-260', '-260', '260', '260', [
        ['0%', '#61EFFF'],
        ['48%', '#18B8E8'],
        ['100%', '#0B74AD'],
      ], true),
      mkGrad('grad-gold', '0%', '0%', '0%', '100%', [
        ['0%', '#FFF275'],
        ['55%', '#FFC11A'],
        ['100%', '#E58E00'],
      ])
    );

    const filter = el('filter', {
      id: 'tray-shadow',
      x: '-16%',
      y: '-12%',
      width: '132%',
      height: '138%',
    });
    filter.appendChild(
      el('feDropShadow', {
        dx: '0',
        dy: '16',
        stdDeviation: '14',
        'flood-color': '#060E22',
        'flood-opacity': '0.55',
      })
    );
    defs.appendChild(filter);

    return defs;
  }

  /**
   * Maps a hex coordinate key to its current viewport client coordinates (for FX arcs).
   */
  getHexClientPoint(key) {
    const pos = this.positions.get(key);
    if (!pos || !this.svg || typeof this.svg.createSVGPoint !== 'function') return null;
    const ctm = this.svg.getScreenCTM();
    if (!ctm) return null;
    const pt = this.svg.createSVGPoint();
    pt.x = pos.x;
    pt.y = pos.y;
    const transformed = pt.matrixTransform(ctm);
    return { x: transformed.x, y: transformed.y };
  }

  initBoard(state) {
    this.currentRadius = state.radius;
    this.hexSize = HEX_SIZE_BY_RADIUS[state.radius] || 35;
    const drawSize = this.hexSize * 0.93;
    this.drawSize = drawSize;
    this.positions.clear();
    this.tileNodes.clear();

    this.layers.tray.innerHTML = '';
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

    for (const id of ['grad-p1', 'grad-p2']) {
      const grad = this.svg.querySelector(`#${id}`);
      if (grad) {
        grad.setAttribute('x1', minX.toFixed(1));
        grad.setAttribute('y1', minY.toFixed(1));
        grad.setAttribute('x2', maxX.toFixed(1));
        grad.setAttribute('y2', maxY.toFixed(1));
      }
    }

    const trayRadius = maxX + this.hexSize * 0.88;
    const bedRadius = maxX + this.hexSize * 0.42;
    const lipDepth = 15;
    const trayPad = trayRadius * 0.08;
    const vbHalfW = trayRadius + trayPad;
    const vbHalfH = trayRadius * (SQRT3 / 2) + trayPad + lipDepth * 0.55;

    this.svg.setAttribute(
      'viewBox',
      `${(-vbHalfW).toFixed(1)} ${(-vbHalfH + lipDepth * 0.35).toFixed(1)} ${(vbHalfW * 2).toFixed(1)} ${(vbHalfH * 2 + lipDepth * 0.25).toFixed(1)}`
    );

    // Carved wooden plinth with chunky 3D bottom lip & recessed arena bed
    this.layers.tray.append(
      el('polygon', {
        class: 'tray-lip',
        points: flatTopHexPoints(0, lipDepth, trayRadius),
        filter: 'url(#tray-shadow)',
      }),
      el('polygon', {
        class: 'tray-outer',
        points: flatTopHexPoints(0, 0, trayRadius),
      }),
      el('polygon', {
        class: 'tray-bevel',
        points: flatTopHexPoints(0, 0, trayRadius - 6),
      }),
      el('polygon', {
        class: 'tray-bed',
        points: flatTopHexPoints(0, 0, bedRadius),
      })
    );

    // Six metallic corner rivets around the carved wooden rim
    const rivetRing = (trayRadius + bedRadius) / 2;
    for (const v of flatTopHexVertices(0, 0, rivetRing)) {
      this.layers.tray.append(
        el('circle', {
          class: 'tray-rivet-rim',
          cx: v.x.toFixed(1),
          cy: v.y.toFixed(1),
          r: '7.6',
        }),
        el('circle', {
          class: 'tray-rivet',
          cx: v.x.toFixed(1),
          cy: v.y.toFixed(1),
          r: '5.3',
        }),
        el('circle', {
          cx: (v.x - 1.5).toFixed(1),
          cy: (v.y - 1.7).toFixed(1),
          r: '1.6',
          fill: '#FFFDE6',
          opacity: '0.88',
        })
      );
    }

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

      // Subtle glossy upper cap on each tile
      const gloss = el('polygon', {
        class: 'tile-gloss',
        points: `${(pos.x - drawSize * 0.62).toFixed(1)},${(pos.y - drawSize * 0.34).toFixed(1)} ${pos.x.toFixed(1)},${(pos.y - drawSize * 0.72).toFixed(1)} ${(pos.x + drawSize * 0.62).toFixed(1)},${(pos.y - drawSize * 0.34).toFixed(1)} ${pos.x.toFixed(1)},${(pos.y - drawSize * 0.1).toFixed(1)}`,
        fill: '#FFFFFF',
      });

      const preview = el('polygon', {
        class: 'preview-stone',
        points: diamondPoints(pos.x, pos.y, drawSize * 0.32),
        fill: '#FF9457',
        stroke: '#181210',
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      });

      group.append(poly, gloss, preview);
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

    const previewColor = state.currentPlayer === 1 ? '#FF8B4D' : '#5CEBFF';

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

    // Seamless merged candy territory islands
    this.layers.links.innerHTML = '';
    const linkWidth = this.drawSize * 1.04;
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

    // Chunky 3D glossy gem seed markers
    this.layers.stones.innerHTML = '';
    const outerR = Math.max(7.2, this.drawSize * 0.30);
    const innerR = Math.max(3.2, this.drawSize * 0.14);
    for (const key of state.seedKeys) {
      const owner = state.cells.get(key);
      if (owner === null) continue;
      const pos = this.positions.get(key);
      const g = el('g');
      g.append(
        el('polygon', {
          class: 'seed-diamond-outer',
          points: diamondPoints(pos.x, pos.y, outerR),
        }),
        el('circle', {
          class: `seed-core is-p${owner}`,
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: innerR.toFixed(2),
        }),
        el('circle', {
          class: 'seed-glint',
          cx: (pos.x - innerR * 0.35).toFixed(2),
          cy: (pos.y - innerR * 0.42).toFixed(2),
          r: (innerR * 0.36).toFixed(2),
        })
      );
      this.layers.stones.appendChild(g);
    }

    // Gold-rimmed circular area power badges with outlined Lilita One numerals
    this.layers.labels.innerHTML = '';
    if (areasInfo && areasInfo.areas.length > 0) {
      const fontSize = state.radius === 5 ? 11.5 : 13.2;
      const r = state.radius === 5 ? 11.5 : 13;
      for (const area of areasInfo.areas) {
        if (area.size < 2 && state.phase !== 'finished') continue;
        const pos = this.positions.get(area.labelKey);
        if (!pos) continue;
        const isSeed = state.seedKeys.has(area.labelKey);
        const offsetY = isSeed ? -this.drawSize * 0.42 : 0;

        const labelText = String(area.size);
        const badgeR = labelText.length >= 2 ? r + 2.2 : r;

        const g = el('g', { class: 'area-badge' });
        g.append(
          el('circle', {
            class: 'area-badge-shadow',
            cx: pos.x.toFixed(2),
            cy: (pos.y + offsetY + 2.4).toFixed(2),
            r: badgeR.toFixed(2),
          }),
          el('circle', {
            class: `area-badge-bg is-p${area.owner}`,
            cx: pos.x.toFixed(2),
            cy: (pos.y + offsetY).toFixed(2),
            r: badgeR.toFixed(2),
          }),
          el('circle', {
            class: `area-badge-core is-p${area.owner}`,
            cx: pos.x.toFixed(2),
            cy: (pos.y + offsetY).toFixed(2),
            r: (badgeR - 2.6).toFixed(2),
          }),
          Object.assign(
            el('text', {
              class: 'area-badge-text',
              x: pos.x.toFixed(2),
              y: (pos.y + offsetY + 0.5).toFixed(2),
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
   * Crisp expanding hex pop ring when a player drops a marker.
   */
  playPlaceFX(key, player) {
    const pos = this.positions.get(key);
    if (!pos) return;

    while (this.layers.fx.childElementCount > 10) {
      this.layers.fx.removeChild(this.layers.fx.firstChild);
    }

    const wrap = el('g', { transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})` });
    const ring = el('polygon', {
      class: `fx-place-ring is-p${player}`,
      points: hexPolygonPoints(0, 0, this.drawSize * 0.94),
    });
    wrap.appendChild(ring);
    this.layers.fx.appendChild(wrap);
    setTimeout(() => wrap.remove(), 380);
  }

  /**
   * Juicy clash starburst + shared edge flash + rising outlined "+1" pop text.
   */
  playEventFX(event, { fastMode = false } = {}) {
    if (!event || fastMode || event.type !== 'clash') return;

    while (this.layers.fx.childElementCount > 8) {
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
    const tx = -dy / len;
    const ty = dx / len;
    const halfEdge = this.drawSize * 0.48;

    const group = el('g');

    // Shared-edge impact flash
    group.appendChild(
      el('line', {
        class: `fx-edge-spark is-p${event.pointWinner}`,
        x1: (midX - tx * halfEdge).toFixed(2),
        y1: (midY - ty * halfEdge).toFixed(2),
        x2: (midX + tx * halfEdge).toFixed(2),
        y2: (midY + ty * halfEdge).toFixed(2),
      })
    );

    // Nested translate wrapper so CSS scale/rotate originates exactly at (midX, midY)
    const burstWrap = el('g', { transform: `translate(${midX.toFixed(2)}, ${midY.toFixed(2)})` });
    const burstInner = el('g', { class: 'fx-starburst' });
    burstInner.appendChild(
      el('polygon', {
        points: starburstPoints(0, 0, this.drawSize * 0.52, this.drawSize * 0.22, 8),
        fill: event.pointWinner === 1 ? '#FFF066' : '#7BF0FF',
        stroke: '#181210',
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      })
    );
    burstWrap.appendChild(burstInner);
    group.appendChild(burstWrap);

    // Rising outlined "+1" callout
    const labelWrap = el('g', { transform: `translate(${midX.toFixed(2)}, ${(midY - 8).toFixed(2)})` });
    const labelText = Object.assign(
      el('text', { class: 'fx-plus-one', x: '0', y: '0' }),
      { textContent: '+1' }
    );
    labelWrap.appendChild(labelText);
    group.appendChild(labelWrap);

    this.layers.fx.appendChild(group);
    setTimeout(() => group.remove(), 660);
  }
}
