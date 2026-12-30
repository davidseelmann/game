import test from 'node:test';
import assert from 'node:assert/strict';

function createMockNode(tag) {
  const node = {
    tagName: tag,
    attrs: {},
    children: [],
    parentNode: null,
    innerHTML: '',
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return this.attrs[k];
    },
    append(...items) {
      for (const item of items) this.appendChild(item);
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    querySelector(selector) {
      if (selector && selector.startsWith('.')) {
        const cls = selector.slice(1);
        return this.children.find((c) => {
          const classes = (c.attrs.class || '').split(/\s+/);
          return classes.includes(cls);
        }) || null;
      }
      return null;
    },
    get firstChild() {
      return this.children[0] || null;
    },
    get childElementCount() {
      return this.children.length;
    },
  };
  return node;
}

const origDocument = globalThis.document;
const origSetTimeout = globalThis.setTimeout;

test('BoardRenderer.playEventFX draws high-visibility crossed swords with medallion/ring and enforces FIFO cap', async () => {
  const timers = [];
  globalThis.document = {
    createElementNS: (_ns, tag) => createMockNode(tag),
  };
  globalThis.setTimeout = (fn) => {
    timers.push(fn);
    return timers.length;
  };

  try {
    const { BoardRenderer } = await import('../js/renderer.js');
    const svg = createMockNode('svg');
    const renderer = new BoardRenderer(svg);
    renderer.drawSize = 34;
    renderer.positions.set('0,0', { x: 10, y: 20 });
    renderer.positions.set('1,0', { x: 50, y: 40 });

    // 1. Winning clash (attacker P1 wins) -> exact midpoint (30.00, 30.00), scale(1.650), ring, back, 2 swords + glint
    renderer.playEventFX({ type: 'clash', player: 1, pointWinner: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 1);
    const winWrap = renderer.layers.fx.children[0];
    assert.equal(winWrap.getAttribute('class'), 'fx-clash-wrap');
    assert.equal(winWrap.getAttribute('transform'), 'translate(30.00, 30.00) scale(1.650)');
    const winSwords = winWrap.children[0];
    assert.equal(winSwords.getAttribute('class'), 'fx-clash-swords is-win is-p1');
    assert.ok(winSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-clash-ring'));
    assert.ok(winSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-clash-back'));
    const winSwordGroups = winSwords.children.filter((c) => c.tagName === 'g');
    assert.equal(winSwordGroups.length, 2);
    assert.ok(winSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-sword-glint'));

    // 2. Unsuccessful clash (attacker P1 fails -> pointWinner: null) with slow pace -> .is-loss.is-slow, ring, back, 2 swords, no glint
    renderer.playEventFX(
      { type: 'clash', player: 1, pointWinner: null, fromKey: '0,0', toKey: '1,0' },
      { pace: 'slow' }
    );
    assert.equal(renderer.layers.fx.childElementCount, 2);
    const lossWrap = renderer.layers.fx.children[1];
    assert.equal(lossWrap.getAttribute('class'), 'fx-clash-wrap');
    assert.equal(lossWrap.getAttribute('transform'), 'translate(30.00, 30.00) scale(1.650)');
    const lossSwords = lossWrap.children[0];
    assert.equal(lossSwords.getAttribute('class'), 'fx-clash-swords is-loss is-slow');
    assert.ok(lossSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-clash-ring'));
    assert.ok(lossSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-clash-back'));
    const lossSwordGroups = lossSwords.children.filter((c) => c.tagName === 'g');
    assert.equal(lossSwordGroups.length, 2);
    assert.equal(lossSwords.children.some((c) => c.getAttribute('class') === 'fx-sword-glint'), false);

    // 3. Fast pace clash -> .is-fast
    renderer.playEventFX(
      { type: 'clash', player: 2, pointWinner: 2, fromKey: '0,0', toKey: '1,0' },
      { pace: 'fast' }
    );
    assert.equal(renderer.layers.fx.children[2].children[0].getAttribute('class'), 'fx-clash-swords is-win is-p2 is-fast');

    // 4. Non-clash events are ignored (no dud FX)
    renderer.playEventFX({ type: 'self', player: 1, fromKey: '0,0', toKey: '1,0' });
    renderer.playEventFX({ type: 'expand', player: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 3);

    // 5. FIFO eviction caps FX layer at 28 nodes (evicting oldest first)
    for (let i = 0; i < 25; i++) {
      renderer.playEventFX({ type: 'clash', player: 1, pointWinner: 1, fromKey: '0,0', toKey: '1,0' });
    }
    assert.equal(renderer.layers.fx.childElementCount, 28);
    assert.equal(renderer.layers.fx.firstChild, winWrap);

    renderer.playEventFX({ type: 'clash', player: 2, pointWinner: null, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 28);
    assert.equal(renderer.layers.fx.firstChild, lossWrap);

    // Fire cleanup callbacks to confirm clean removal
    for (const fn of timers) fn();
    assert.equal(renderer.layers.fx.childElementCount, 0);
  } finally {
    globalThis.document = origDocument;
    globalThis.setTimeout = origSetTimeout;
  }
});

test('BoardRenderer.render draws recessed hex-core seeds and avoids badge-on-seed overlap', async () => {
  const createFullMockNode = (tag) => {
    const classes = new Set();
    const node = {
      tagName: tag,
      attrs: {},
      children: [],
      parentNode: null,
      _innerHTML: '',
      textContent: '',
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) { classes.delete(c); return false; }
            classes.add(c); return true;
          }
          if (force) classes.add(c); else classes.delete(c);
          return Boolean(force);
        },
      },
      set innerHTML(v) {
        this._innerHTML = v;
        if (v === '') this.children = [];
      },
      get innerHTML() { return this._innerHTML; },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'class') {
          classes.clear();
          for (const part of String(v).split(/\s+/).filter(Boolean)) classes.add(part);
        }
      },
      getAttribute(k) { return this.attrs[k]; },
      addEventListener() {},
      append(...items) { for (const item of items) this.appendChild(item); },
      appendChild(child) {
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      querySelector() { return null; },
      get firstChild() { return this.children[0] || null; },
      get childElementCount() { return this.children.length; },
    };
    return node;
  };

  globalThis.document = {
    createElementNS: (_ns, tag) => createFullMockNode(tag),
  };

  try {
    const { BoardRenderer } = await import('../js/renderer.js');
    const { createGame, computeAreas } = await import('../js/engine.js');
    const svg = createFullMockNode('svg');
    const renderer = new BoardRenderer(svg);

    // Case 1: Area with 1 seed + 2 non-seed tiles -> badge placed on a non-seed tile, seed rendered as hex core
    const state = createGame({ preset: 'small', mode: 'ai-easy', numPlayers: 2 });
    state.phase = 'fighting';
    state.cells.set('0,0', 1);
    state.seedKeys.add('0,0');
    state.cells.set('1,0', 1);
    state.cells.set('-1,0', 1);
    renderer.render(state, computeAreas(state));

    assert.equal(renderer.layers.labels.childElementCount, 1);
    const badgeKey1 = renderer.layers.labels.children[0].getAttribute('data-key');
    assert.ok(badgeKey1 !== '0,0', `Expected badge on non-seed tile, got ${badgeKey1}`);
    assert.equal(renderer.layers.stones.childElementCount, 1);
    const seedGroup = renderer.layers.stones.children[0];
    assert.ok(seedGroup.children.some((c) => c.attrs.class?.includes('seed-well')));
    assert.ok(seedGroup.children.some((c) => c.attrs.class?.includes('seed-core')));
    assert.equal(seedGroup.children.some((c) => c.attrs.class?.includes('seed-diamond-outer')), false);

    // Case 2: All-seed cluster (2 adjacent seeds) -> badge covers one seed tile and hides that seed emblem
    const state2 = createGame({ preset: 'small', mode: 'ai-easy', numPlayers: 2 });
    state2.phase = 'prep';
    state2.cells.set('0,0', 1);
    state2.seedKeys.add('0,0');
    state2.cells.set('1,0', 1);
    state2.seedKeys.add('1,0');
    renderer.render(state2, computeAreas(state2));

    assert.equal(renderer.layers.labels.childElementCount, 1);
    const coveredKey = renderer.layers.labels.children[0].getAttribute('data-key');
    assert.ok(coveredKey === '0,0' || coveredKey === '1,0');
    // Only the uncovered seed emblem should remain (zero badge-on-seed collision)
    assert.equal(renderer.layers.stones.childElementCount, 1);

    // Case 3: Shaded tile renders .hex-shaded-cell overlay and playDestroyFX emits .fx-tile-destroy
    state2.shadedKeys.add('0,0');
    renderer.render(state2, computeAreas(state2));
    assert.equal(renderer.layers.shaded.childElementCount, 1);
    assert.equal(renderer.layers.shaded.children[0].getAttribute('class'), 'hex-shaded-cell');
    assert.equal(renderer.layers.shaded.children[0].getAttribute('data-key'), '0,0');
    assert.ok(renderer.tileNodes.get('0,0').group.classList.contains('is-shaded'));

    const origST = globalThis.setTimeout;
    const fxTimers = [];
    globalThis.setTimeout = (fn) => { fxTimers.push(fn); return fxTimers.length; };
    try {
      renderer.playDestroyFX('0,0', 1);
      assert.equal(renderer.layers.fx.childElementCount, 1);
      const dPoly = renderer.layers.fx.children[0].children[0];
      assert.equal(dPoly.getAttribute('class'), 'fx-tile-destroy is-p1');
      for (const fn of fxTimers) fn();
      assert.equal(renderer.layers.fx.childElementCount, 0);
    } finally {
      globalThis.setTimeout = origST;
    }
  } finally {
    globalThis.document = origDocument;
  }
});
