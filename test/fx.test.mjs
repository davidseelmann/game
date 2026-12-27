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
    querySelector() {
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

test('BoardRenderer.playEventFX draws tiny crossed swords at border midpoint and grey circles for duds', async () => {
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

    // 1. Winning clash (attacker P1 wins) -> exact midpoint (30.00, 30.00), .is-win.is-p1, 2 swords + glint
    renderer.playEventFX({ type: 'clash', player: 1, pointWinner: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 1);
    const winWrap = renderer.layers.fx.children[0];
    assert.equal(winWrap.getAttribute('transform'), 'translate(30.00, 30.00) scale(1.000)');
    const winSwords = winWrap.children[0];
    assert.equal(winSwords.getAttribute('class'), 'fx-clash-swords is-win is-p1');
    const winSwordGroups = winSwords.children.filter((c) => c.tagName === 'g');
    assert.equal(winSwordGroups.length, 2);
    assert.ok(winSwords.children.some((c) => c.tagName === 'circle' && c.getAttribute('class') === 'fx-sword-glint'));

    // 2. Losing clash (attacker P1 loses to P2) -> exact midpoint, .is-loss (grey), 2 swords, no glint
    renderer.playEventFX({ type: 'clash', player: 1, pointWinner: 2, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 2);
    const lossWrap = renderer.layers.fx.children[1];
    assert.equal(lossWrap.getAttribute('transform'), 'translate(30.00, 30.00) scale(1.000)');
    const lossSwords = lossWrap.children[0];
    assert.equal(lossSwords.getAttribute('class'), 'fx-clash-swords is-loss');
    const lossSwordGroups = lossSwords.children.filter((c) => c.tagName === 'g');
    assert.equal(lossSwordGroups.length, 2);
    assert.equal(lossSwords.children.some((c) => c.getAttribute('class') === 'fx-sword-glint'), false);

    // 3. Dud (self) -> small grey circle centered on toKey (50.00, 40.00)
    renderer.playEventFX({ type: 'self', player: 1, fromKey: '0,0', toKey: '1,0' });
    assert.equal(renderer.layers.fx.childElementCount, 3);
    const dudWrap = renderer.layers.fx.children[2];
    assert.equal(dudWrap.getAttribute('transform'), 'translate(50.00, 40.00)');
    const dudCircle = dudWrap.children[0];
    assert.equal(dudCircle.tagName, 'circle');
    assert.equal(dudCircle.getAttribute('class'), 'fx-dud-circle');

    // Fire cleanup callbacks to confirm clean removal
    for (const fn of timers) fn();
    assert.equal(renderer.layers.fx.childElementCount, 0);
  } finally {
    globalThis.document = origDocument;
    globalThis.setTimeout = origSetTimeout;
  }
});
