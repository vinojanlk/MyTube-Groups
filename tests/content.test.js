// tests/content.test.js - Tests for content-UI helpers in build/core.js
const test = require('node:test');
const assert = require('node:assert');
const Core = require('../build/core.js');

test('flattenTree produces preorder rows with depth', () => {
  const d = Core.emptyData();
  const a = Core.createGroup(d, 'A');
  const b = Core.createGroup(d, 'B', a);
  const c = Core.createGroup(d, 'C', b);
  const rows = Core.flattenTree(Core.buildGroupTree(d.groups));
  assert.deepStrictEqual(rows.map(r => r.name), ['A', 'B', 'C']);
  assert.deepStrictEqual(rows.map(r => r.depth), [0, 1, 2]);
});

test('isChannelPageUrl recognizes channel forms only', () => {
  assert.ok(Core.isChannelPageUrl('https://www.youtube.com/@handle'));
  assert.ok(Core.isChannelPageUrl('https://www.youtube.com/channel/UCabc'));
  assert.ok(Core.isChannelPageUrl('https://www.youtube.com/c/name'));
  assert.ok(!Core.isChannelPageUrl('https://www.youtube.com/watch?v=x'));
  assert.ok(!Core.isChannelPageUrl('https://www.youtube.com/feed/subscriptions'));
});

test('pageKeyFromUrl is stable and distinct per context', () => {
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/@h'), 'channel:@h');
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/channel/UCa'), 'channel:UCa');
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/watch?v=Z9'), 'watch:Z9');
  assert.strictEqual(Core.pageKeyFromUrl('https://www.youtube.com/watch?v=Z9'), Core.pageKeyFromUrl('https://www.youtube.com/watch?v=Z9&t=10'));
});

test('extractChannelInfoFromMeta resolves id/title/url', () => {
  const info = Core.extractChannelInfoFromMeta({ url: 'https://www.youtube.com/channel/UCxyz', title: 'My Chan', icon: 'http://x/y.png' });
  assert.strictEqual(info.id, 'UCxyz');
  assert.strictEqual(info.title, 'My Chan');
  assert.strictEqual(info.url, 'https://www.youtube.com/channel/UCxyz');
  const h = Core.extractChannelInfoFromMeta({ url: 'https://www.youtube.com/@someone' });
  assert.strictEqual(h.id, '@someone');
  assert.strictEqual(Core.extractChannelInfoFromMeta({}), null);
});

test('MountRegistry prevents duplicate injection per key', () => {
  const reg = Core.MountRegistry();
  assert.strictEqual(reg.claim('k1', {}), true);
  assert.strictEqual(reg.claim('k1', {}), false); // duplicate blocked
  assert.strictEqual(reg.claim('k2', {}), true);
  assert.deepStrictEqual(reg.keys().sort(), ['k1', 'k2']);
  assert.strictEqual(reg.release('k1'), true);
  assert.strictEqual(reg.claim('k1', {}), true); // re-claim after release
  assert.strictEqual(reg.has('k1'), true);
});

test('navigation key change implies stale cleanup decision', () => {
  const ch = Core.pageKeyFromUrl('https://www.youtube.com/@a');
  const w = Core.pageKeyFromUrl('https://www.youtube.com/watch?v=1');
  assert.notStrictEqual(ch, w);
  // non-channel page => assignment should be cleaned
  assert.ok(!Core.isChannelPageUrl('https://www.youtube.com/watch?v=1'));
});
