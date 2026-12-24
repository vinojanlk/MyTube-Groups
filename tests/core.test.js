// tests/core.test.js - Unit tests for build/core.js (pure logic, UMD/CommonJS)
const test = require('node:test');
const assert = require('node:assert');
const Core = require('../build/core.js');

function fresh() { return Core.emptyData(); }

test('group creation sets fields and default order', () => {
  const d = fresh();
  const id = Core.createGroup(d, '  Tech  ');
  assert.ok(d.groups[id]);
  assert.strictEqual(d.groups[id].name, 'Tech');
  assert.strictEqual(d.groups[id].parentId, null);
  assert.deepStrictEqual(d.groups[id].channels, []);
});

test('group creation rejects empty name', () => {
  const d = fresh();
  assert.throws(() => Core.createGroup(d, '   '), /required/);
});

test('rename group updates name and rejects empty', () => {
  const d = fresh();
  const id = Core.createGroup(d, 'Old');
  Core.renameGroup(d, id, 'New');
  assert.strictEqual(d.groups[id].name, 'New');
  assert.throws(() => Core.renameGroup(d, id, ''), /required/);
});

test('delete group cascades to descendants and unassigns channels', () => {
  const d = fresh();
  const parent = Core.createGroup(d, 'Parent');
  const child = Core.createGroup(d, 'Child', parent);
  const grand = Core.createGroup(d, 'Grand', child);
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan' });
  Core.addChannelToGroup(d, 'UC1', grand);
  const removed = Core.deleteGroup(d, parent);
  assert.strictEqual(removed, 3);
  assert.strictEqual(d.groups[parent], undefined);
  assert.strictEqual(d.groups[child], undefined);
  assert.strictEqual(d.groups[grand], undefined);
  assert.deepStrictEqual(d.channels['UC1'].groups, []);
});

test('unlimited nested groups build a tree', () => {
  const d = fresh();
  let pid = null;
  const ids = [];
  for (let i = 0; i < 6; i++) { pid = Core.createGroup(d, 'L' + i, pid); ids.push(pid); }
  const tree = Core.buildGroupTree(d.groups);
  let node = tree[0];
  let depth = 1;
  while (node.children.length) { node = node.children[0]; depth++; }
  assert.strictEqual(depth, 6);
});

test('circular nesting prevention via moveGroup', () => {
  const d = fresh();
  const a = Core.createGroup(d, 'A');
  const b = Core.createGroup(d, 'B', a);
  const c = Core.createGroup(d, 'C', b);
  assert.throws(() => Core.moveGroup(d, a, c), /descendant/);
  assert.throws(() => Core.moveGroup(d, a, a), /own parent/);
});

test('normalizeData breaks pre-existing cycles', () => {
  const raw = {
    groups: {
      g1: { name: 'G1', parentId: 'g2' },
      g2: { name: 'G2', parentId: 'g1' }
    }
  };
  const n = Core.normalizeData(raw);
  // At least one link must be severed to guarantee a forest
  const roots = Object.values(n.groups).filter(g => g.parentId === null);
  assert.ok(roots.length >= 1);
});

test('moveGroup relocates and rejects unknown parent', () => {
  const d = fresh();
  const a = Core.createGroup(d, 'A');
  const b = Core.createGroup(d, 'B');
  Core.moveGroup(d, b, a);
  assert.strictEqual(d.groups[b].parentId, a);
  assert.throws(() => Core.moveGroup(d, a, 'nope'), /not found/);
});

test('channel assignment stays symmetric', () => {
  const d = fresh();
  const g = Core.createGroup(d, 'G');
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan', url: 'https://www.youtube.com/channel/UC1' });
  Core.setChannelGroups(d, 'UC1', [g]);
  assert.ok(d.groups[g].channels.includes('UC1'));
  assert.ok(d.channels['UC1'].groups.includes(g));
  Core.removeChannelFromGroup(d, 'UC1', g);
  assert.ok(!d.groups[g].channels.includes('UC1'));
  assert.ok(!d.channels['UC1'].groups.includes(g));
});

test('tag lifecycle and toggle', () => {
  const d = fresh();
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan' });
  const t = Core.createTag(d, 'Fav', '#ff0000');
  assert.strictEqual(d.tags[t].color, '#ff0000');
  assert.strictEqual(Core.toggleChannelTag(d, 'UC1', t), true);
  assert.ok(d.channels['UC1'].tags.includes(t));
  assert.ok(d.tags[t].channelIds.includes('UC1'));
  Core.renameTag(d, t, 'Renamed');
  assert.strictEqual(d.tags[t].name, 'Renamed');
  assert.strictEqual(Core.toggleChannelTag(d, 'UC1', t), false);
  assert.ok(!d.channels['UC1'].tags.includes(t));
  Core.deleteTag(d, t);
  assert.strictEqual(d.tags[t], undefined);
});

test('export/import roundtrip merge and replace', () => {
  const d = fresh();
  const g = Core.createGroup(d, 'G');
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan' });
  Core.addChannelToGroup(d, 'UC1', g);
  const json = Core.exportJson(d);

  const replaced = Core.importJson(fresh(), json, 'replace');
  assert.ok(replaced.groups[g]);
  assert.ok(replaced.channels['UC1']);

  const merged = Core.importJson(fresh(), json, 'merge');
  assert.ok(merged.groups[g]);
});

test('import rejects invalid JSON', () => {
  assert.throws(() => Core.importJson(fresh(), 'not json', 'merge'), /Invalid JSON/);
});

test('extractChannelFromUrl handles forms', () => {
  assert.strictEqual(Core.extractChannelFromUrl('https://www.youtube.com/channel/UCabc123').id, 'UCabc123');
  assert.strictEqual(Core.extractChannelFromUrl('https://www.youtube.com/@somehandle').id, '@somehandle');
  assert.strictEqual(Core.extractChannelFromUrl('https://www.youtube.com/watch?v=x'), null);
});
