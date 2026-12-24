// tests/discovery.test.js - Tests for build/discovery.js (subscription discovery engine)
// DOM-dependent but uses a minimal constructed document; no live network.

const test = require('node:test');
const assert = require('node:assert');

const Discovery = require('../build/discovery.js');

// Build a minimal mock element that behaves like a DOM element for our selectors.
function makeEntry(html) {
  const linkMatch = html.match(/href="([^"]+)"/);
  const nameMatch = html.match(/<span[^>]*>([^<]+)<\/span>/);
  const iconMatch = html.match(/src="([^"]+)"/);

  const el = {
    querySelector(sel) {
      // SELECTORS.channelLink = 'a[href*="/channel/"], a[href^="/@"], ...'
      if (/a\[/.test(sel) || sel.includes('href')) {
        return linkMatch ? { getAttribute: () => linkMatch[1] } : null;
      }
      if (/yt-formatted-string/.test(sel)) {
        return nameMatch ? { textContent: nameMatch[1] } : null;
      }
      if (/img/.test(sel) || /avatar/.test(sel)) {
        return iconMatch ? { src: iconMatch[1], getAttribute: () => iconMatch[1] } : null;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (/yt-formatted-string/.test(sel)) {
        return nameMatch ? [{ textContent: nameMatch[1] }] : [];
      }
      if (/a\[/.test(sel) || sel.includes('href')) {
        return linkMatch ? [{ getAttribute: () => linkMatch[1] }] : [];
      }
      if (/img/.test(sel) || /avatar/.test(sel)) {
        return iconMatch ? [{ src: iconMatch[1], getAttribute: () => iconMatch[1] }] : [];
      }
      return [];
    },
    closest(sel) { return null; }
  };
  return el;
}

// Build a minimal mock document whose querySelectorAll returns the given entries.
function makeDoc(entries) {
  return {
    querySelectorAll(sel) {
      return entries;
    },
    querySelector(sel) { return null; },
    scrollingElement: { scrollTop: 0, scrollHeight: 1000 }
  };
}

test('extractChannelIdFromUrl handles all channel forms', () => {
  assert.strictEqual(
    Discovery.extractChannelIdFromUrl('https://www.youtube.com/channel/UCabc123'),
    'UCabc123'
  );
  assert.strictEqual(
    Discovery.extractChannelIdFromUrl('https://www.youtube.com/@somehandle'),
    '@somehandle'
  );
  assert.strictEqual(
    Discovery.extractChannelIdFromUrl('https://www.youtube.com/c/channelname'),
    'channelname'
  );
  assert.strictEqual(
    Discovery.extractChannelIdFromUrl('https://www.youtube.com/user/username'),
    'username'
  );
  assert.strictEqual(Discovery.extractChannelIdFromUrl('https://www.youtube.com/watch?v=x'), null);
  assert.strictEqual(Discovery.extractChannelIdFromUrl(''), null);
});

test('extractChannelFromElement extracts id/title/url/icon', () => {
  const el = makeEntry(
    '<div><a href="/channel/UCxyz"><span>My Channel</span></a><img src="https://img/avatar.png"/></div>'
  );
  const info = Discovery.extractChannelFromElement(el);
  assert.ok(info);
  assert.strictEqual(info.id, 'UCxyz');
  assert.strictEqual(info.title, 'My Channel');
  assert.ok(info.url.includes('/channel/UCxyz'));
  assert.strictEqual(info.icon, 'https://img/avatar.png');
});

test('extractChannelFromElement returns null for no identity', () => {
  const el = makeEntry('<div><a href="/watch?v=x"><span>Not a channel</span></a></div>');
  assert.strictEqual(Discovery.extractChannelFromElement(el), null);
});

test('discoverSubscriptions deduplicates by channel id', () => {
  const entry1 = makeEntry('<div><a href="/channel/UC1"><span>Ch1</span></a></div>');
  const entry2 = makeEntry('<div><a href="/channel/UC1"><span>Ch1 dup</span></a></div>');
  const entry3 = makeEntry('<div><a href="/channel/UC2"><span>Ch2</span></a></div>');
  const doc = makeDoc([entry1, entry2, entry3]);
  const results = Discovery.discoverSubscriptions(doc);
  assert.strictEqual(results.length, 2);
  const ids = results.map((r) => r.id).sort();
  assert.deepStrictEqual(ids, ['UC1', 'UC2']);
});

test('discoverSubscriptions skips entries without identity', () => {
  const good = makeEntry('<div><a href="/channel/UCgood"><span>Good</span></a></div>');
  const bad = makeEntry('<div><a href="/watch?v=x"><span>Bad</span></a></div>');
  const doc = makeDoc([bad, good]);
  const results = Discovery.discoverSubscriptions(doc);
  assert.strictEqual(results.length, 1);
  assert.strictEqual(results[0].id, 'UCgood');
});

test('isSubscriptionsPageUrl recognizes subscription pages', () => {
  assert.ok(Discovery.isSubscriptionsPageUrl('https://www.youtube.com/feed/channels'));
  assert.ok(Discovery.isSubscriptionsPageUrl('https://www.youtube.com/subscription_center'));
  assert.ok(Discovery.isSubscriptionsPageUrl('https://www.youtube.com/feed/subscriptions'));
  assert.ok(!Discovery.isSubscriptionsPageUrl('https://www.youtube.com/watch?v=x'));
  assert.ok(!Discovery.isSubscriptionsPageUrl('https://www.youtube.com/@handle'));
});

test('scrollAndDiscover stops when no new results found', async () => {
  const entry = makeEntry('<div><a href="/channel/UCstatic"><span>Static</span></a></div>');
  const doc = makeDoc([entry]);

  const results = await Discovery.scrollAndDiscover(doc, { maxScrolls: 5, scrollDelay: 0 });
  assert.strictEqual(results.length, 1);
  assert.strictEqual(results[0].id, 'UCstatic');
});

test('SUBSCRIPTIONS_PATHS contains expected paths', () => {
  assert.ok(Array.isArray(Discovery.SUBSCRIPTIONS_PATHS));
  assert.ok(Discovery.SUBSCRIPTIONS_PATHS.includes('/feed/channels'));
});
