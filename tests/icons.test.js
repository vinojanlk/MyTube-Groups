// tests/icons.test.js - Unit tests for TubeNexus AI Icon Studio (search, validation, persistence)
const test = require('node:test');
const assert = require('node:assert');
const Core = require('../build/core.js');
const Icons = require('../build/icons.js');

test('Icon Studio: offline search filters by query, category, and paginates', async () => {
  Icons.clearSearchCache();
  const page1 = await Icons.searchIcons({ page: 1, pageSize: 10 });
  assert.strictEqual(page1.items.length, 10);
  assert.ok(page1.total >= 30);
  assert.strictEqual(page1.hasMore, true);
  assert.strictEqual(page1.cached, false);

  // Repeat call hits cache
  const page1Cached = await Icons.searchIcons({ page: 1, pageSize: 10 });
  assert.strictEqual(page1Cached.cached, true);
  assert.deepStrictEqual(page1Cached.items.map((i) => i.id), page1.items.map((i) => i.id));

  const tech = await Icons.searchIcons({ category: 'Tech & AI', pageSize: 50 });
  assert.ok(tech.items.length > 0);
  assert.ok(tech.items.every((i) => i.category === 'Tech & AI'));

  const ai = await Icons.searchIcons({ query: 'ai', pageSize: 50 });
  assert.ok(ai.items.some((i) => i.id === 'cpu' || i.id === 'bot'));
});

test('Icon Studio: extensible provider registration works', async () => {
  Icons.registerProvider('mock-pack', {
    search(opts) {
      return {
        items: [{ value: 'iconify:mdi:rocket', id: 'mdi:rocket', name: 'Rocket', category: 'mdi', provider: 'mock-pack' }],
        total: 1, page: opts.page || 1, pageSize: opts.pageSize || 24, hasMore: false, provider: 'mock-pack', cached: false
      };
    }
  });
  const res = await Icons.searchIcons({ provider: 'mock-pack', query: 'rocket' });
  assert.strictEqual(res.provider, 'mock-pack');
  assert.strictEqual(res.items[0].value, 'iconify:mdi:rocket');
});

test('Icon Studio: optional Iconify online search supports pagination and caching', async () => {
  Icons.clearSearchCache();
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return {
      ok: true,
      async json() { return { icons: ['lucide:cpu', 'tabler:brain'], total: 2 }; }
    };
  };
  const r1 = await Icons.searchIconifyOnline({ query: 'ai', page: 1, pageSize: 10, fetchImpl });
  assert.strictEqual(calls, 1);
  assert.strictEqual(r1.items.length, 2);
  assert.strictEqual(r1.items[0].value, 'iconify:lucide:cpu');

  const r2 = await Icons.searchIconifyOnline({ query: 'ai', page: 1, pageSize: 10, fetchImpl });
  assert.strictEqual(calls, 1, 'second identical online query must use cache');
  assert.strictEqual(r2.cached, true);
});

test('Icon Studio: validates custom image MIME type and size', () => {
  assert.strictEqual(Icons.validateImageFile({ type: 'image/png', size: 1024 }).ok, true);
  assert.strictEqual(Icons.validateImageFile({ type: 'image/jpeg', size: 2048 }).ok, true);
  assert.strictEqual(Icons.validateImageFile({ type: 'image/webp', size: 4096 }).ok, true);

  assert.strictEqual(Icons.validateImageFile({ type: 'image/svg+xml', size: 512 }).ok, false);
  assert.strictEqual(Icons.validateImageFile({ type: 'application/pdf', size: 512 }).ok, false);
  assert.strictEqual(Icons.validateImageFile({ type: 'image/png', size: 0 }).ok, false);
  assert.strictEqual(Icons.validateImageFile({ type: 'image/png', size: Icons.MAX_UPLOAD_BYTES + 1 }).ok, false);
});

test('Icon Studio: isValidIconValue allows safe icons and rejects unsafe values', () => {
  assert.strictEqual(Icons.isValidIconValue(''), true);
  assert.strictEqual(Icons.isValidIconValue('svg:cpu'), true);
  assert.strictEqual(Icons.isValidIconValue('svg:nonexistent'), false);
  assert.strictEqual(Icons.isValidIconValue('iconify:lucide:folder'), true);
  assert.strictEqual(Icons.isValidIconValue('🚀'), true);
  assert.strictEqual(Icons.isValidIconValue('<script>alert(1)</script>'), false);
  assert.strictEqual(Icons.isValidIconValue('data:image/png;base64,iVBORw0KGgo='), true);
  assert.strictEqual(Icons.isValidIconValue('data:image/svg+xml;base64,PHN2Zz4='), false);
});

test('Icon Studio: recents and favorites tracking works cleanly', () => {
  let settings = {};
  settings = Icons.recordRecentIcon(settings, 'svg:cpu');
  settings = Icons.recordRecentIcon(settings, '🚀');
  settings = Icons.recordRecentIcon(settings, 'svg:cpu');
  assert.deepStrictEqual(settings.iconStudio.recents, ['svg:cpu', '🚀']);

  const fav1 = Icons.toggleFavoriteIcon(settings, 'svg:cpu');
  assert.strictEqual(fav1.favorited, true);
  assert.deepStrictEqual(fav1.settings.iconStudio.favorites, ['svg:cpu']);

  const fav2 = Icons.toggleFavoriteIcon(fav1.settings, 'svg:cpu');
  assert.strictEqual(fav2.favorited, false);
  assert.deepStrictEqual(fav2.settings.iconStudio.favorites, []);
});

test('Icon Studio: renderIconMarkup respects color and hidden option', () => {
  const svgHtml = Icons.renderIconMarkup('svg:cpu', { size: 18, color: '#35d3c4' });
  assert.ok(svgHtml.includes('<svg'));
  assert.ok(svgHtml.includes('#35d3c4'));
  assert.strictEqual(Icons.renderIconMarkup('svg:cpu', { hidden: true }), '');
  const emojiHtml = Icons.renderIconMarkup('🤖', { size: 16 });
  assert.ok(emojiHtml.includes('🤖'));
});

test('Icon Studio: group icon settings persist across normalizeData, tree, and backup/restore', () => {
  const data = Core.emptyData();
  const gid = Core.createGroup(data, 'AI Channels');
  Core.setGroupIcon(data, gid, { icon: 'svg:bot', iconColor: '#35d3c4', iconHidden: false });
  data.settings = Icons.recordRecentIcon(data.settings, 'svg:bot');
  data.settings = Icons.toggleFavoriteIcon(data.settings, 'svg:bot').settings;

  const tree = Core.buildGroupTree(data.groups);
  assert.strictEqual(tree[0].icon, 'svg:bot');
  assert.strictEqual(tree[0].iconColor, '#35d3c4');
  assert.strictEqual(tree[0].iconHidden, false);

  const flat = Core.flattenTree(tree);
  assert.strictEqual(flat[0].icon, 'svg:bot');

  const json = Core.exportJson(data);
  const restored = Core.importJson(Core.emptyData(), json, 'replace');
  assert.strictEqual(restored.groups[gid].icon, 'svg:bot');
  assert.strictEqual(restored.groups[gid].iconColor, '#35d3c4');
  assert.strictEqual(restored.groups[gid].iconHidden, false);
  assert.deepStrictEqual(restored.settings.iconStudio.favorites, ['svg:bot']);
  assert.deepStrictEqual(restored.settings.iconStudio.recents, ['svg:bot']);
});
