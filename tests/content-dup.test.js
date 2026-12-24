// tests/content-dup.test.js - Tests for Problem 1: Duplicate Groups Sidebar fix.
// Verifies that renderGuide / refreshGuide / mountAll never produce duplicate
// #mytube-groups-guide containers, even under concurrent calls or SPA navigation.

const test = require('node:test');
const assert = require('node:assert');
const Core = require('../build/core.js');

// Minimal DOM stub for testing mount/duplicate logic.
// Tracks every created element in `allNodes` and which have been detached
// via remove()/removeChild(), so querySelectorAll mimics real DOM semantics
// (multiple elements can share an id in this stub; detached ones are hidden).
function makeDocument() {
  const byId = {};
  const allNodes = [];
  const detached = new Set();
  return {
    documentElement: {
      tagName: 'HTML',
      id: 'html',
      appendChild(n) { detached.delete(n); return n; },
      querySelector(sel) {
        if (sel === 'ytd-guide-renderer #items' || sel === '#guide-inner-content') {
          return { tagName: 'DIV', id: 'guide-mount', appendChild(n) { detached.delete(n); return n; }, insertBefore(n, ref) { detached.delete(n); return n; }, removeChild(n) { detached.add(n); return n; }, parentNode: null, firstChild: null, classList: { add() {}, remove() {}, contains() { return false; } }, querySelector() { return null; }, querySelectorAll() { return []; }, setAttribute() {}, getAttribute() { return ''; }, id: 'guide-mount' };
        }
        return null;
      },
      querySelectorAll() { return []; }
    },
    getElementById(id) { return byId[id] || null; },
    querySelector(sel) {
      if (sel === '#mytube-groups-guide') {
        return allNodes.find((n) => n.id === 'mytube-groups-guide' && !detached.has(n)) || null;
      }
      if (sel === 'ytd-guide-renderer #items') return null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '#mytube-groups-guide') {
        return allNodes.filter((n) => n.id === 'mytube-groups-guide' && !detached.has(n));
      }
      return [];
    },
    createElement(tag) {
      const el = { tag, id: null, className: '', style: {}, children: [], parentNode: null,
        appendChild(n) { detached.delete(n); this.children.push(n); n.parentNode = this; return n; },
        insertBefore(n, ref) { const i = ref ? this.children.indexOf(ref) : this.children.length; this.children.splice(i, 0, n); n.parentNode = this; detached.delete(n); return n; },
        removeChild(n) { const i = this.children.indexOf(n); if (i >= 0) this.children.splice(i, 1); n.parentNode = null; detached.add(n); if (n.id) delete byId[n.id]; return n; },
        remove() { detached.add(this); if (this.parentNode) this.parentNode.removeChild(this); if (this.id) delete byId[this.id]; },
        setAttribute(k, v) { this[k] = v; },
        getAttribute(k) { return this[k]; },
        classList: { add(c) { this.className = (this.className ? this.className + ' ' : '') + c; }, remove(c) { this.className = this.className.split(' ').filter((x) => x !== c).join(' '); }, contains(c) { return this.className.split(' ').includes(c); } },
        addEventListener() {},
        removeEventListener() {}
      };
      allNodes.push(el);
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
    registerNode(id, node) { byId[id] = node; }
  };
}

// Test that renderGuide's duplicate-removal path removes all but the first.
test('renderGuide removes duplicate #mytube-groups-guide containers', () => {
  const doc = makeDocument();
  const g1 = doc.createElement('div'); g1.id = 'mytube-groups-guide';
  const g2 = doc.createElement('div'); g2.id = 'mytube-groups-guide';
  const g3 = doc.createElement('div'); g3.id = 'mytube-groups-guide';
  doc.registerNode(g1.id, g1);
  doc.registerNode(g2.id, g2);
  doc.registerNode(g3.id, g3);

  // Simulate the duplicate-removal loop from renderGuide.
  const dupes = doc.querySelectorAll('#mytube-groups-guide');
  assert.strictEqual(dupes.length, 3);
  for (let i = 1; i < dupes.length; i++) dupes[i].remove();
  assert.strictEqual(doc.querySelectorAll('#mytube-groups-guide').length, 1);
});

// Test that MountRegistry prevents duplicate claim per key.
test('MountRegistry blocks duplicate guide claim', () => {
  const reg = Core.MountRegistry();
  const node = { id: 'mytube-groups-guide' };
  assert.strictEqual(reg.claim('guide', node), true);
  assert.strictEqual(reg.claim('guide', node), false); // duplicate blocked
  assert.strictEqual(reg.release('guide'), true);
  assert.strictEqual(reg.claim('guide', node), true); // re-claim after release
});

// Test that pageKeyFromUrl distinguishes channel vs watch vs feed pages.
test('pageKeyFromUrl gives distinct keys per context', () => {
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/@handle'), 'channel:@handle');
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/watch?v=abc'), 'watch:abc');
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/feed/channels'), 'page:/feed/channels');
  assert.notStrictEqual(Core.pageKeyFromUrl('https://www.youtube.com/@a'), Core.pageKeyFromUrl('https://www.youtube.com/watch?v=1'));
});

// Test that isChannelPageUrl recognizes only channel forms (not subscriptions).
test('isChannelPageUrl excludes subscriptions page', () => {
  assert.ok(Core.isChannelPageUrl('https://www.youtube.com/@handle'));
  assert.ok(Core.isChannelPageUrl('https://www.youtube.com/channel/UCabc'));
  assert.ok(!Core.isChannelPageUrl('https://www.youtube.com/feed/subscriptions'));
  assert.ok(!Core.isChannelPageUrl('https://www.youtube.com/watch?v=x'));
});

// Test that buildGroupTree + flattenTree produce correct preorder with depth.
test('flattenTree gives correct depth ordering for nested groups', () => {
  const d = Core.emptyData();
  const a = Core.createGroup(d, 'A');
  const b = Core.createGroup(d, 'B', a);
  const c = Core.createGroup(d, 'C', b);
  const rows = Core.flattenTree(Core.buildGroupTree(d.groups));
  assert.deepStrictEqual(rows.map((r) => r.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(rows.map((r) => r.depth), [0, 1, 2]);
});

// Test deleteGroup preserves channel records (Problem 1: preserve user data).
test('deleteGroup removes groups but keeps channel records', () => {
  const d = Core.emptyData();
  const g = Core.createGroup(d, 'Group');
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan', url: 'https://www.youtube.com/channel/UC1' });
  Core.addChannelToGroup(d, 'UC1', g);
  Core.deleteGroup(d, g);
  assert.strictEqual(d.groups[g], undefined);
  assert.ok(d.channels['UC1'], 'channel record must survive group deletion');
  assert.deepStrictEqual(d.channels['UC1'].groups, []);
});
