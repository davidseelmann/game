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
