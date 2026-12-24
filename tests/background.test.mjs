// tests/background.test.mjs - Test RSS parsing + import safety (no live network)
import test from 'node:test';
import assert from 'node:assert';

// Import background module. No chrome/browser global -> guarded top-level is a no-op.
const bg = await import('../build/background.js');

const RSS = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <yt:videoId>abc123</yt:videoId>
    <title>First Video</title>
    <link href="https://www.youtube.com/watch?v=abc123"/>
    <published>2024-01-01T00:00:00Z</published>
    <media:thumbnail url="https://img/1.jpg"/>
  </entry>
  <entry>
    <yt:videoId>def456</yt:videoId>
    <title>Second Video</title>
    <link href="https://www.youtube.com/watch?v=def456"/>
    <published>2024-01-02T00:00:00Z</published>
  </entry>
</feed>`;

test('parseRSSFeed extracts entries without DOM', () => {
  const items = bg.parseRSSFeed(RSS);
  assert.strictEqual(items.length, 2);
  assert.strictEqual(items[0].id, 'abc123');
  assert.strictEqual(items[0].title, 'First Video');
  assert.strictEqual(items[1].id, 'def456');
});

test('parseRSSFeed returns empty for junk', () => {
  assert.deepStrictEqual(bg.parseRSSFeed('nothing here'), []);
});

test('background module exports expected functions', () => {
  assert.strictEqual(typeof bg.fetchAllFeeds, 'function');
  assert.strictEqual(typeof bg.setupAlarms, 'function');
});
