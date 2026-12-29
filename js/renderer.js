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
      depth: el('g', { id: 'layer-depth' }),
      grid: el('g', { id: 'layer-grid' }),
      links: el('g', { id: 'layer-links' }),
      innerGrid: el('g', { id: 'layer-inner-grid' }),
      golden: el('g', { id: 'layer-golden' }),
      stones: el('g', { id: 'layer-stones' }),
      hint: el('g', { id: 'layer-hint' }),
      labels: el('g', { id: 'layer-labels' }),
      fx: el('g', { id: 'layer-fx' }),
    };

    this.svg.append(
      this.layers.tray,
      this.layers.depth,
      this.layers.grid,
      this.layers.links,
      this.layers.innerGrid,
      this.layers.golden,
      this.layers.stones,
      this.layers.hint,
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
      mkGrad('grad-frame-stone', '0%', '0%', '0%', '100%', [
        ['0%', '#495C7E'],
        ['52%', '#2D3C57'],
        ['100%', '#1B2538'],
      ]),
      mkGrad('grad-arena-bed', '0%', '0%', '0%', '100%', [
        ['0%', '#16243D'],
        ['100%', '#0B1426'],
      ]),
      mkGrad('grad-empty', '0%', '0%', '0%', '100%', [
        ['0%', '#4E5563'],
        ['55%', '#393F4C'],
        ['100%', '#272B36'],
      ]),
      mkGrad('grad-p1', '-260', '-260', '260', '260', [
        ['0%', '#FF9457'],
        ['48%', '#FF4D2E'],
        ['100%', '#CC2214'],
      ], true),
      mkGrad('grad-p2', '-260', '-260', '260', '260', [
        ['0%', '#62F0FF'],
        ['48%', '#19BAE8'],
        ['100%', '#0B74AD'],
      ], true),
      mkGrad('grad-p3', '-260', '-260', '260', '260', [
        ['0%', '#8EFF5E'],
        ['48%', '#29CC48'],
        ['100%', '#11852A'],
      ], true),
      mkGrad('grad-gold', '0%', '0%', '0%', '100%', [
        ['0%', '#FFF380'],
        ['55%', '#FFC11A'],
        ['100%', '#D48200'],
      ]),
      mkGrad('grad-badge-p1', '0%', '0%', '0%', '100%', [
        ['0%', '#FF8A47'],
        ['56%', '#EB3B1E'],
        ['100%', '#AD1A0E'],
      ]),
      mkGrad('grad-badge-p2', '0%', '0%', '0%', '100%', [
        ['0%', '#54ECFF'],
        ['56%', '#13A8DC'],
        ['100%', '#08649C'],
      ]),
      mkGrad('grad-badge-p3', '0%', '0%', '0%', '100%', [
        ['0%', '#7CFF5B'],
        ['56%', '#21B83E'],
        ['100%', '#0D7022'],
      ]),
      mkGrad('grad-gem-p1', '0%', '0%', '100%', '100%', [
        ['0%', '#FFF6A3'],
        ['52%', '#FF9E3D'],
        ['100%', '#D93118'],
      ]),
      mkGrad('grad-gem-p2', '0%', '0%', '100%', '100%', [
        ['0%', '#E0FCFF'],
        ['52%', '#52E8FF'],
        ['100%', '#0C88C4'],
      ]),
      mkGrad('grad-gem-p3', '0%', '0%', '100%', '100%', [
        ['0%', '#E2FFD4'],
        ['52%', '#6BFF57'],
        ['100%', '#128F2C'],
      ])
    );

    const trayFilter = el('filter', {
      id: 'tray-shadow',
      x: '-16%',
      y: '-12%',
      width: '132%',
      height: '138%',
    });
    trayFilter.appendChild(
      el('feDropShadow', {
        dx: '0',
        dy: '16',
        stdDeviation: '14',
        'flood-color': '#040814',
        'flood-opacity': '0.68',
      })
    );

    const badgeFilter = el('filter', {
      id: 'badge-shadow',
      x: '-40%',
      y: '-35%',
      width: '180%',
      height: '190%',
    });
    badgeFilter.appendChild(
      el('feDropShadow', {
        dx: '0',
        dy: '3.5',
        stdDeviation: '3.2',
        'flood-color': '#000000',
        'flood-opacity': '0.56',
      })
    );

    defs.append(trayFilter, badgeFilter);

    return defs;
  }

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

  _setGradStops(id, colors) {
    if (!this.svg || typeof this.svg.querySelector !== 'function' || !Array.isArray(colors)) return;
    const grad = this.svg.querySelector(`#${id}`);
    if (!grad || !grad.children) return;
    const stops = grad.children;
    for (let i = 0; i < stops.length && i < colors.length; i++) {
      stops[i].setAttribute('stop-color', colors[i]);
    }
  }

  applyTheme(theme) {
    if (!theme) return;
    this.activeTheme = theme;
    this._setGradStops('grad-frame-stone', theme.trayStone);
    this._setGradStops('grad-arena-bed', theme.trayBed);
    this._setGradStops('grad-gold', theme.trayGold);
    this._setGradStops('grad-empty', theme.emptyTile);
    this._setGradStops('grad-p1', theme.p1.grad);
    this._setGradStops('grad-p2', theme.p2.grad);
    this._setGradStops('grad-p3', theme.p3.grad);
    this._setGradStops('grad-badge-p1', theme.p1.badge);
    this._setGradStops('grad-badge-p2', theme.p2.badge);
    this._setGradStops('grad-badge-p3', theme.p3.badge);
    this._setGradStops('grad-gem-p1', theme.p1.gem);
    this._setGradStops('grad-gem-p2', theme.p2.gem);
    this._setGradStops('grad-gem-p3', theme.p3.gem);
  }

  findNearestLegalHex(clientX, clientY, state, maxFactor = 1.18) {
    if (!state || state.phase !== 'prep' || !this.svg || typeof this.svg.createSVGPoint !== 'function') {
      return null;
    }
    const ctm = this.svg.getScreenCTM();
    if (!ctm || typeof ctm.inverse !== 'function') return null;
    const pt = this.svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(ctm.inverse());
    const maxDist = this.hexSize * maxFactor;
    const maxDistSq = maxDist * maxDist;
    let bestKey = null;
    let bestDistSq = maxDistSq;

    for (const [key, owner] of state.cells.entries()) {
      if (owner !== null || !isLegalPlacement(state, key)) continue;
      const pos = this.positions.get(key);
      if (!pos) continue;
      const dx = svgPt.x - pos.x;
      const dy = svgPt.y - pos.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestKey = key;
      }
    }
    return bestKey;
  }

  flashTile(key) {
    const pos = this.positions.get(key);
    if (!pos) return;
    const flash = el('polygon', {
      class: 'fx-hit-flash',
      points: hexPolygonPoints(pos.x, pos.y, this.drawSize * 0.96),
    });
    this.layers.fx.appendChild(flash);
    setTimeout(() => flash.remove(), 110);
  }

  setAimedHex(key) {
    if (this._aimedKey === key) return;
    if (this._aimedKey) {
      const prev = this.tileNodes.get(this._aimedKey);
      if (prev && prev.group && prev.group.classList) prev.group.classList.remove('is-aimed');
    }
    this._aimedKey = key || null;
    if (this._aimedKey) {
      const next = this.tileNodes.get(this._aimedKey);
      if (next && next.group && next.group.classList && next.group.classList.contains('is-legal')) {
        next.group.classList.add('is-aimed');
      } else {
        this._aimedKey = null;
      }
    }
  }

  renderGoldenHexes(goldenKeys) {
    if (!this.layers.golden) return;
    this.layers.golden.innerHTML = '';
    if (!goldenKeys || goldenKeys.size === 0) return;

    const r = Math.max(9.5, this.drawSize * 0.36);
    for (const key of goldenKeys) {
      const pos = this.positions.get(key);
      if (!pos) continue;
      const wrap = el('g', {
        class: 'golden-hex-wrap',
        transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`,
      });
      const bob = el('g', { class: 'golden-hex-bob' });
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? r : r * 0.46;
        pts.push(`${(Math.cos(ang) * rad).toFixed(1)},${(Math.sin(ang) * rad).toFixed(1)}`);
      }
      bob.append(
        el('circle', {
          class: 'golden-hex-halo',
          cx: '0',
          cy: '0',
          r: (this.drawSize * 0.62).toFixed(1),
        }),
        el('polygon', {
          class: 'golden-hex-star',
          points: pts.join(' '),
        }),
        el('circle', {
          class: 'golden-hex-spec',
          cx: (-r * 0.22).toFixed(1),
          cy: (-r * 0.24).toFixed(1),
          r: (r * 0.16).toFixed(1),
        }),
        el('path', {
          class: 'golden-hex-gleam',
          d: `M 0 ${(-r * 1.18).toFixed(1)} L ${(r * 0.2).toFixed(1)} ${(-r * 0.2).toFixed(1)} L ${(r * 1.18).toFixed(1)} 0 L ${(r * 0.2).toFixed(1)} ${(r * 0.2).toFixed(1)} L 0 ${(r * 1.18).toFixed(1)} L ${(-r * 0.2).toFixed(1)} ${(r * 0.2).toFixed(1)} L ${(-r * 1.18).toFixed(1)} 0 L ${(-r * 0.2).toFixed(1)} ${(-r * 0.2).toFixed(1)} Z`,
        })
      );
      wrap.appendChild(bob);
      this.layers.golden.appendChild(wrap);
    }
  }

  renderHintHex(hintKey) {
    if (!this.layers.hint) return;
    this.layers.hint.innerHTML = '';
    if (!hintKey) return;
    const pos = this.positions.get(hintKey);
    if (!pos) return;
    const g = el('g', {
      class: 'hint-tap-wrap',
      transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`,
    });
    g.append(
      el('polygon', {
        class: 'hint-hex-ring',
        points: hexPolygonPoints(0, 0, this.drawSize * 0.96),
      }),
      el('circle', {
        class: 'hint-pulse-dot',
        cx: '0',
        cy: '0',
        r: (this.drawSize * 0.28).toFixed(1),
      }),
      el('circle', {
        class: 'hint-pulse-ring',
        cx: '0',
        cy: '0',
        r: (this.drawSize * 0.44).toFixed(1),
      })
    );
    this.layers.hint.appendChild(g);
  }

  initBoard(state) {
    this.currentRadius = state.radius;
    this.hexSize = HEX_SIZE_BY_RADIUS[state.radius] || 35;
    const drawSize = this.hexSize * 0.92;
    const tileDepth = state.radius === 5 ? 3.8 : 4.6;
    this.drawSize = drawSize;
    this.positions.clear();
    this.tileNodes.clear();

    this.layers.tray.innerHTML = '';
    this.layers.depth.innerHTML = '';
    this.layers.grid.innerHTML = '';
    this.layers.links.innerHTML = '';
    this.layers.innerGrid.innerHTML = '';
    this.layers.golden.innerHTML = '';
    this.layers.stones.innerHTML = '';
    this.layers.hint.innerHTML = '';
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

    for (const id of ['grad-p1', 'grad-p2', 'grad-p3']) {
      const grad = typeof this.svg.querySelector === 'function' ? this.svg.querySelector(`#${id}`) : null;
      if (grad) {
        grad.setAttribute('x1', minX.toFixed(1));
        grad.setAttribute('y1', minY.toFixed(1));
        grad.setAttribute('x2', maxX.toFixed(1));
        grad.setAttribute('y2', maxY.toFixed(1));
      }
    }

    const trayRadius = maxX + this.hexSize * 0.86;
    const bedRadius = maxX + this.hexSize * 0.42;
    const lipDepth = 15;
    const trayPad = trayRadius * 0.05;
    const vbHalfW = trayRadius + trayPad;
    const vbHalfH = trayRadius * (SQRT3 / 2) + trayPad + lipDepth * 0.52;

    this.svg.setAttribute(
      'viewBox',
      `${(-vbHalfW).toFixed(1)} ${(-vbHalfH + lipDepth * 0.35).toFixed(1)} ${(vbHalfW * 2).toFixed(1)} ${(vbHalfH * 2 + lipDepth * 0.2).toFixed(1)}`
    );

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
        class: 'tray-gold-rim',
        points: flatTopHexPoints(0, 0, trayRadius - 5),
      }),
      el('polygon', {
        class: 'tray-bevel',
        points: flatTopHexPoints(0, 0, trayRadius - 8),
      }),
      el('polygon', {
        class: 'tray-bed',
        points: flatTopHexPoints(0, 0, bedRadius),
      })
    );

    const rivetRing = (trayRadius + bedRadius) / 2;
    for (const v of flatTopHexVertices(0, 0, rivetRing)) {
      this.layers.tray.append(
        el('circle', {
          class: 'tray-rivet-rim',
          cx: v.x.toFixed(1),
          cy: v.y.toFixed(1),
          r: '7.4',
        }),
        el('circle', {
          class: 'tray-rivet',
          cx: v.x.toFixed(1),
          cy: v.y.toFixed(1),
          r: '5.1',
        }),
        el('circle', {
          cx: (v.x - 1.4).toFixed(1),
          cy: (v.y - 1.6).toFixed(1),
          r: '1.5',
          fill: '#FFFDE6',
          opacity: '0.9',
        })
      );
    }

    for (const c of state.coords) {
      const pos = this.positions.get(c.key);

      const depthPoly = el('polygon', {
        class: 'hex-depth',
        points: hexPolygonPoints(pos.x, pos.y + tileDepth, drawSize),
      });
      this.layers.depth.appendChild(depthPoly);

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

      const gloss = el('polygon', {
        class: 'tile-gloss',
        points: `${(pos.x - drawSize * 0.62).toFixed(1)},${(pos.y - drawSize * 0.34).toFixed(1)} ${pos.x.toFixed(1)},${(pos.y - drawSize * 0.72).toFixed(1)} ${(pos.x + drawSize * 0.62).toFixed(1)},${(pos.y - drawSize * 0.34).toFixed(1)} ${pos.x.toFixed(1)},${(pos.y - drawSize * 0.08).toFixed(1)}`,
        fill: '#FFFFFF',
      });

      const pillSpec = el('ellipse', {
        class: 'tile-specular-pill',
        cx: (pos.x - drawSize * 0.24).toFixed(1),
        cy: (pos.y - drawSize * 0.36).toFixed(1),
        rx: (drawSize * 0.22).toFixed(1),
        ry: (drawSize * 0.09).toFixed(1),
        transform: `rotate(-28 ${(pos.x - drawSize * 0.24).toFixed(1)} ${(pos.y - drawSize * 0.36).toFixed(1)})`,
      });

      const preview = el('polygon', {
        class: 'preview-stone',
        points: diamondPoints(pos.x, pos.y, drawSize * 0.32),
        fill: '#FF9457',
        stroke: '#14161F',
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      });

      group.append(poly, gloss, pillSpec, preview);
      group.addEventListener('click', () => {
        if (typeof this.onHexClick === 'function') {
          this.onHexClick(c.key);
        }
      });

      this.layers.grid.appendChild(group);
      this.tileNodes.set(c.key, { group, poly, depthPoly, preview });
    }
  }

  render(state, areasInfo, { interactive = false, bounceAreaKeys = null } = {}) {
    if (this.currentRadius !== state.radius) {
      this.initBoard(state);
    }

    if (this.svg && this.svg.classList) {
      this.svg.classList.toggle('is-your-turn', Boolean(interactive && state.phase === 'prep'));
    }
    if (!interactive || state.phase !== 'prep') {
      this.setAimedHex(null);
    }

    const previewColor =
      state.currentPlayer === 1
        ? '#FF8B4D'
        : state.currentPlayer === 2
          ? '#5CEBFF'
          : '#7CFF5B';

    for (const [key, owner] of state.cells.entries()) {
      const node = this.tileNodes.get(key);
      if (!node) continue;

      const isLegal = interactive && state.phase === 'prep' && owner === null && isLegalPlacement(state, key);

      node.group.classList.toggle('is-p1', owner === 1);
      node.group.classList.toggle('is-p2', owner === 2);
      node.group.classList.toggle('is-p3', owner === 3);
      node.group.classList.toggle('is-legal', isLegal);

      node.depthPoly.classList.toggle('is-p1', owner === 1);
      node.depthPoly.classList.toggle('is-p2', owner === 2);
      node.depthPoly.classList.toggle('is-p3', owner === 3);

      node.preview.setAttribute('fill', previewColor);
      node.group.setAttribute(
        'aria-label',
        owner === 1
          ? `Hex ${key}, Player 1`
          : owner === 2
            ? `Hex ${key}, Player 2`
            : owner === 3
              ? `Hex ${key}, Player 3`
              : `Hex ${key}, empty`
      );
    }

    // Seamless raised merged territories
    this.layers.links.innerHTML = '';
    this.layers.innerGrid.innerHTML = '';
    const linkWidth = this.drawSize * 1.05;
    const innerGridSize = this.hexSize * 0.99;
    const drawnPairs = new Set();
    const drawnTriples = new Set();

    for (const [key, owner] of state.cells.entries()) {
      if (owner === null) continue;
      const pA = this.positions.get(key);
      const neighbors = state.neighborMap.get(key);
      const fillUrl = `url(#grad-p${owner})`;

      // Subtle low-opacity inner hex outline so individual tiles remain countable
      this.layers.innerGrid.appendChild(
        el('polygon', {
          class: 'hex-inner-grid',
          points: hexPolygonPoints(pA.x, pA.y, innerGridSize),
        })
      );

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

    // Glowing multi-faceted mini-gem seed markers
    this.layers.stones.innerHTML = '';
    const outerR = Math.max(7.6, this.drawSize * 0.31);
    const facetR = outerR * 0.56;
    for (const key of state.seedKeys) {
      const owner = state.cells.get(key);
      if (owner === null) continue;
      const pos = this.positions.get(key);
      const g = el('g');
      g.append(
        el('circle', {
          class: `seed-halo is-p${owner}`,
          cx: pos.x.toFixed(2),
          cy: pos.y.toFixed(2),
          r: (outerR * 1.25).toFixed(2),
        }),
        el('polygon', {
          class: `seed-diamond-outer is-p${owner}`,
          points: diamondPoints(pos.x, pos.y, outerR),
        }),
        el('polygon', {
          class: 'seed-facet',
          points: `${pos.x.toFixed(2)},${(pos.y - outerR + 1.4).toFixed(2)} ${(pos.x + facetR).toFixed(2)},${pos.y.toFixed(2)} ${pos.x.toFixed(2)},${(pos.y - facetR * 0.25).toFixed(2)} ${(pos.x - facetR).toFixed(2)},${pos.y.toFixed(2)}`,
        }),
        el('circle', {
          class: 'seed-glint',
          cx: (pos.x - outerR * 0.22).toFixed(2),
          cy: (pos.y - outerR * 0.34).toFixed(2),
          r: (outerR * 0.19).toFixed(2),
        })
      );
      this.layers.stones.appendChild(g);
    }

    // Floating, glossy, dynamically scaled territory count medallions with player-colored outer rims
    this.layers.labels.innerHTML = '';
    if (areasInfo && areasInfo.areas.length > 0) {
      const baseFontSize = state.radius === 5 ? 13.5 : 15;
      const baseR = state.radius === 5 ? 13 : 14.5;
      for (const area of areasInfo.areas) {
        if (area.size < 2 && state.phase !== 'finished') continue;
        const pos = this.positions.get(area.labelKey);
        if (!pos) continue;
        const isSeed = state.seedKeys.has(area.labelKey);
        const offsetY = isSeed ? -this.drawSize * 0.44 : 0;

        const labelText = String(area.size);
        const sizeBoost = Math.min(0.32, Math.log2(Math.max(1, area.size)) * 0.06);
        const digitPad = labelText.length >= 2 ? 2.2 : 0;
        const badgeR = (baseR + digitPad) * (0.94 + sizeBoost * 0.72);
        const fontSize = baseFontSize * (0.96 + sizeBoost * 0.42);
        const cy = pos.y + offsetY;
        const shouldBounce =
          bounceAreaKeys && area.cells.some((cellKey) => bounceAreaKeys.has(cellKey));

        const wrap = el('g', {
          class: 'area-badge',
          transform: `translate(${pos.x.toFixed(2)}, ${cy.toFixed(2)})`,
          filter: 'url(#badge-shadow)',
        });
        const inner = el('g', {
          class: shouldBounce ? 'area-badge-inner is-badge-pop' : 'area-badge-inner',
        });

        inner.append(
          el('circle', {
            class: `area-badge-rim is-p${area.owner}`,
            cx: '0',
            cy: '1.2',
            r: (badgeR + 2.4).toFixed(2),
          }),
          el('circle', {
            class: `area-badge-bg is-p${area.owner}`,
            cx: '0',
            cy: '0',
            r: badgeR.toFixed(2),
          }),
          el('ellipse', {
            class: 'area-badge-gloss',
            cx: '0',
            cy: (-badgeR * 0.44).toFixed(2),
            rx: (badgeR * 0.62).toFixed(2),
            ry: (badgeR * 0.26).toFixed(2),
          }),
          Object.assign(
            el('text', {
              class: 'area-badge-text',
              x: '0',
              y: '0.6',
              style: `font-size: ${fontSize.toFixed(1)}px`,
            }),
            { textContent: labelText }
          )
        );

        wrap.appendChild(inner);
        this.layers.labels.appendChild(wrap);
      }
    }
  }

  clearFX() {
    this.layers.fx.innerHTML = '';
  }

  /**
   * Tile placement micro-animation: hex pop (0.8 -> 1.12 -> 1.0) + radial flash ring.
   */
  playPlaceFX(key, player) {
    const pos = this.positions.get(key);
    if (!pos) return;

    while (this.layers.fx.childElementCount > 12) {
      this.layers.fx.removeChild(this.layers.fx.firstChild);
    }

    const wrap = el('g', { transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})` });
    wrap.append(
      el('polygon', {
        class: `fx-tile-pop is-p${player}`,
        points: hexPolygonPoints(0, 0, this.drawSize * 0.94),
      }),
      el('polygon', {
        class: `fx-place-ring is-p${player}`,
        points: hexPolygonPoints(0, 0, this.drawSize * 0.94),
      })
    );
    this.layers.fx.appendChild(wrap);
    setTimeout(() => wrap.remove(), 380);
  }

  /**
   * Snappy pop/flash for newly claimed tiles during Auto-Fight expansions.
   */
  playClaimPopFX(key, player) {
    const pos = this.positions.get(key);
    if (!pos) return;

    while (this.layers.fx.childElementCount > 12) {
      this.layers.fx.removeChild(this.layers.fx.firstChild);
    }

    const wrap = el('g', { transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})` });
    wrap.appendChild(
      el('polygon', {
        class: `fx-tile-pop is-p${player}`,
        points: hexPolygonPoints(0, 0, this.drawSize * 0.92),
      })
    );
    this.layers.fx.appendChild(wrap);
    setTimeout(() => wrap.remove(), 280);
  }

  playEventFX(event, { fastMode = false, pace = null } = {}) {
    if (!event) return;

    const effectivePace = pace || (fastMode ? 'fast' : 'normal');
    const paceClass =
      effectivePace === 'fast' ? ' is-fast' : effectivePace === 'slow' ? ' is-slow' : '';

    while (this.layers.fx.childElementCount >= 28) {
      const oldestDud =
        typeof this.layers.fx.querySelector === 'function'
          ? this.layers.fx.querySelector('.fx-dud-wrap')
          : null;
      const toRemove = oldestDud || this.layers.fx.firstChild;
      if (!toRemove) break;
      this.layers.fx.removeChild(toRemove);
    }

    if (event.type === 'self') {
      const pos = this.positions.get(event.toKey) || this.positions.get(event.fromKey);
      if (!pos) return;

      const wrap = el('g', {
        class: 'fx-dud-wrap',
        transform: `translate(${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`,
      });
      wrap.appendChild(
        el('circle', {
          class: `fx-dud-circle${paceClass}`,
          cx: '0',
          cy: '0',
          r: (this.drawSize * 0.165).toFixed(2),
        })
      );
      this.layers.fx.appendChild(wrap);
      const dudCleanupMs = effectivePace === 'fast' ? 210 : effectivePace === 'slow' ? 420 : 300;
      setTimeout(() => wrap.remove(), dudCleanupMs);
      return;
    }

    if (event.type !== 'clash') return;

    const pA = this.positions.get(event.fromKey);
    const pB = this.positions.get(event.toKey);
    if (!pA || !pB) return;

    const midX = (pA.x + pB.x) / 2;
    const midY = (pA.y + pB.y) / 2;
    const scale = ((this.drawSize / 34) * 1.65).toFixed(3);
    const attackerWon = event.pointWinner === event.player;
    const stateClass = attackerWon ? `is-win is-p${event.player}` : 'is-loss';

    const wrap = el('g', {
      class: 'fx-clash-wrap',
      transform: `translate(${midX.toFixed(2)}, ${midY.toFixed(2)}) scale(${scale})`,
    });
    const swords = el('g', {
      class: `fx-clash-swords ${stateClass}${paceClass}`,
    });

    const makeSword = (sideClass) => {
      const g = el('g', { class: `fx-sword ${sideClass}` });
      g.append(
        el('path', {
          class: 'fx-sword-blade',
          d: 'M 0,-8.6 L 2.1,-5.4 L 1.5,2.4 L -1.5,2.4 L -2.1,-5.4 Z',
        }),
        el('path', {
          class: 'fx-sword-hilt',
          d: 'M -3.9,2.2 L 3.9,2.2 L 3.9,3.8 L -3.9,3.8 Z',
        }),
        el('path', {
          class: 'fx-sword-hilt',
          d: 'M -1.15,3.8 L 1.15,3.8 L 1.15,6.8 L -1.15,6.8 Z',
        })
      );
      return g;
    };

    swords.append(
      el('circle', {
        class: 'fx-clash-ring',
        cx: '0',
        cy: '0',
        r: '10.5',
      }),
      el('circle', {
        class: 'fx-clash-back',
        cx: '0',
        cy: '0',
        r: '9.8',
      }),
      makeSword('fx-sword-l'),
      makeSword('fx-sword-r')
    );

    if (attackerWon) {
      swords.appendChild(
        el('circle', {
          class: 'fx-sword-glint',
          cx: '0',
          cy: '-0.4',
          r: '2.6',
        })
      );
    }

    wrap.appendChild(swords);
    this.layers.fx.appendChild(wrap);
    const clashCleanupMs = effectivePace === 'fast' ? 330 : effectivePace === 'slow' ? 660 : 500;
    setTimeout(() => wrap.remove(), clashCleanupMs);
  }
}
