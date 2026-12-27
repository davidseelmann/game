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

test('BoardRenderer.playEventFX draws high-visibility crossed swords with medallion/ring and evicts duds first', async () => {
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

    // 2. Losing clash (attacker P1 loses to P2) with slow pace -> .is-loss.is-slow, ring, back, 2 swords, no glint
    renderer.playEventFX(
      { type: 'clash', player: 1, pointWinner: 2, fromKey: '0,0', toKey: '1,0' },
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

    // 4. Dud (self) -> small grey circle centered on toKey (50.00, 40.00) with .fx-dud-wrap
    renderer.playEventFX({ type: 'self', player: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 4);
    const dudWrap = renderer.layers.fx.children[3];
    assert.equal(dudWrap.getAttribute('class'), 'fx-dud-wrap');
    assert.equal(dudWrap.getAttribute('transform'), 'translate(50.00, 40.00)');
    const dudCircle = dudWrap.children[0];
    assert.equal(dudCircle.tagName, 'circle');
    assert.equal(dudCircle.getAttribute('class'), 'fx-dud-circle');

    // 5. Slow dud -> .is-slow
    renderer.playEventFX({ type: 'self', player: 1, fromKey: '0,0', toKey: '1,0' }, { pace: 'slow' });
    assert.equal(renderer.layers.fx.children[4].children[0].getAttribute('class'), 'fx-dud-circle is-slow');

    // 6. Eviction prefers removing duds before clash icons when FX layer hits capacity (28)
    for (let i = 0; i < 23; i++) {
      renderer.playEventFX({ type: 'self', player: 1, fromKey: '0,0', toKey: '1,0' });
    }
    assert.equal(renderer.layers.fx.childElementCount, 28);
    renderer.playEventFX({ type: 'clash', player: 1, pointWinner: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 28);
    const clashCount = renderer.layers.fx.children.filter(
      (c) => c.getAttribute('class') === 'fx-clash-wrap'
    ).length;
    assert.equal(clashCount, 4, 'existing clash icons should be preserved while oldest dud is evicted');

    // Fire cleanup callbacks to confirm clean removal
    for (const fn of timers) fn();
    assert.equal(renderer.layers.fx.childElementCount, 0);
  } finally {
    globalThis.document = origDocument;
    globalThis.setTimeout = origSetTimeout;
  }
});
