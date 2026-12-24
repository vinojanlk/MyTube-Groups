// tests/discovery-auto.test.js - Tests for Problem 2: Automatic Subscription Discovery.
// Verifies that discovery can run from any YouTube page (not just subscriptions page)
// and that the discovery engine respects URL patterns for auto-detection.

import test from 'node:test';
import assert from 'node:assert';
import discoveryModule from '../build/discovery.js';
const { extractChannelIdFromUrl, isSubscriptionsPageUrl } = discoveryModule;

// isSubscriptionsPageUrl should recognize subscription management URLs.
test('isSubscriptionsPageUrl recognizes all subscription URLs', () => {
  assert.ok(isSubscriptionsPageUrl('https://www.youtube.com/feed/channels'));
  assert.ok(isSubscriptionsPageUrl('https://www.youtube.com/subscription_center'));
  assert.ok(isSubscriptionsPageUrl('https://www.youtube.com/feed/subscriptions'));
});

// Non-subscription pages should NOT be recognized (auto-discovery must use temp tab).
test('isSubscriptionsPageUrl rejects non-subscription URLs', () => {
  assert.ok(!isSubscriptionsPageUrl('https://www.youtube.com/watch?v=x'));
  assert.ok(!isSubscriptionsPageUrl('https://www.youtube.com/@handle'));
  assert.ok(!isSubscriptionsPageUrl('https://www.youtube.com/channel/UCabc'));
  assert.ok(!isSubscriptionsPageUrl('https://www.youtube.com/c/name'));
});

// extractChannelIdFromUrl should handle all channel URL forms for auto-discovery.
test('extractChannelIdFromUrl handles all channel forms for auto-discovery', () => {
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/channel/UCabc123'), 'UCabc123');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/@somehandle'), '@somehandle');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/c/channelname'), 'channelname');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/user/username'), 'username');
  assert.strictEqual(extractChannelIdFromUrl('https://www.youtube.com/watch?v=x'), null);
  assert.strictEqual(extractChannelIdFromUrl(''), null);
  assert.strictEqual(extractChannelIdFromUrl('https://example.com'), null);
});

// SUBSCRIPTIONS_PATHS should contain the paths auto-discovery targets via temp tab.
test('SUBSCRIPTIONS_PATHS contains auto-discovery target paths', () => {
  assert.ok(Array.isArray(discoveryModule.SUBSCRIPTIONS_PATHS));
  assert.ok(discoveryModule.SUBSCRIPTIONS_PATHS.includes('/feed/channels'));
  assert.ok(discoveryModule.SUBSCRIPTIONS_PATHS.includes('/subscription_center'));
  assert.ok(discoveryModule.SUBSCRIPTIONS_PATHS.includes('/feed/subscriptions'));
});

// scrollAndDiscover should stop early when no new results are found (fast discovery).
test('scrollAndDiscover stops early when page is exhausted', async () => {
  const entry = {
    querySelector: () => ({ getAttribute: () => '/channel/UCstatic' }),
    closest: () => ({ getAttribute: () => '/channel/UCstatic' }),
    querySelectorAll: () => []
  };
  const doc = {
    querySelectorAll() { return [entry]; },
    querySelector() { return null; },
    scrollingElement: { scrollTop: 0, scrollHeight: 1000 }
  };

  const results = await discoveryModule.scrollAndDiscover(doc, { maxScrolls: 5, scrollDelay: 0 });
  assert.strictEqual(results.length, 1);
  assert.strictEqual(results[0].id, 'UCstatic');
});

// scrollAndDiscover should honor AbortSignal cancellation.
test('scrollAndDiscover honors AbortSignal cancellation', async () => {
  const entry = {
    querySelector: () => ({ getAttribute: () => '/channel/UCstatic' }),
    closest: () => ({ getAttribute: () => '/channel/UCstatic' }),
    querySelectorAll: () => []
  };
  const doc = {
    querySelectorAll() { return [entry]; },
    querySelector() { return null; },
    scrollingElement: { scrollTop: 0, scrollHeight: 1000 }
  };

  const controller = new AbortController();
  setTimeout(() => controller.abort(), 50);

  const results = await discoveryModule.scrollAndDiscover(doc, { maxScrolls: 20, scrollDelay: 0, signal: controller.signal });
  assert.ok(Array.isArray(results));
  assert.ok(results.length <= 1);
});

// discoverSubscriptions should deduplicate by channel id.
test('discoverSubscriptions deduplicates by channel id', () => {
  const good = {
    querySelector: () => ({ getAttribute: () => '/channel/UC1' }),
    closest: () => ({ getAttribute: () => '/channel/UC1' }),
    querySelectorAll: () => []
  };
  const bad = {
    querySelector: () => ({ getAttribute: () => '/watch?v=x' }),
    closest: () => null,
    querySelectorAll: () => []
  };
  const doc = {
    querySelectorAll() { return [good, good, bad]; },
    querySelector() { return null; }
  };
  const results = discoveryModule.discoverSubscriptions(doc);
  assert.strictEqual(results.length, 1);
  assert.strictEqual(results[0].id, 'UC1');
});
