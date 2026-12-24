// build/discovery.js - Subscription discovery engine for MyTube Groups
// Discovers YouTube subscriptions from the subscriptions page DOM.
// UMD module: works in browser, content scripts, and Node tests.
// All DOM extraction is pure and testable with a constructed document.

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MyTubeDiscovery = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // YouTube URLs that represent the subscriptions / subscriptions-management page.
  const SUBSCRIPTIONS_PATHS = ['/feed/channels', '/subscription_center', '/feed/subscriptions'];

  // Selectors for YouTube's subscriptions page markup. Kept robust across
  // minor YouTube markup revisions by matching multiple alternatives.
  const SELECTORS = {
    channelEntry: 'ytd-channel-renderer, ytd-subscription-renderer',
    channelLink:
      'a[href*="/channel/"], a[href^="/@"], a[href^="/c/"], a[href^="/user/"]',
    channelName: 'yt-formatted-string',
    channelAvatar:
      'img#img, yt-img-shadow img, #avatar img, ytd-channel-renderer img',
    loadMoreButton:
      'ytd-more-button-renderer, #load-more-button, paper-button[aria-label*="More"]',
    spinner: 'yt-spinner, #spinner'
  };

  // Extract a stable YouTube channel identity from a URL.
  // Returns the channel ID (UC...) or handle (@...) or null.
  function extractChannelIdFromUrl(url) {
    if (!url) return null;
    try {
      const u = new URL(url, 'https://www.youtube.com');
      const path = u.pathname;
      const m = path.match(/^\/channel\/(UC[\w-]+)/);
      if (m) return m[1];
      const hm = path.match(/^\/(@[\w.\-]+)/);
      if (hm) return hm[1];
      const cm = path.match(/^\/(?:c|user)\/([\w.\-]+)/);
      if (cm) return cm[1];
    } catch (e) {
      return null;
    }
    return null;
  }

  // Extract a single channel entry DOM element into a channel info object.
  // Returns null if no stable channel identity can be determined.
  function extractChannelFromElement(el) {
    if (!el) return null;

    const link = el.querySelector(SELECTORS.channelLink) || el.closest('a');
    const href = link ? (link.getAttribute('href') || '') : '';
    let url = '';
    try {
      if (href) url = new URL(href, 'https://www.youtube.com').href;
    } catch (e) {
      url = '';
    }

    let channelId = extractChannelIdFromUrl(url);
    if (!channelId && link) {
      channelId = extractChannelIdFromUrl(link.getAttribute('href') || '');
    }

    // Channel name: first non-empty yt-formatted-string text.
    let name = '';
    const nameEls = el.querySelectorAll(SELECTORS.channelName);
    for (const ne of nameEls) {
      const text = (ne.textContent || '').trim();
      if (text) {
        name = text;
        break;
      }
    }

    // Avatar / icon.
    let icon = '';
    const avatarEl = el.querySelector(SELECTORS.channelAvatar);
    if (avatarEl) {
      icon = avatarEl.src || avatarEl.getAttribute('src') || '';
    }

    if (!channelId) return null;

    return {
      id: channelId,
      title: name || channelId,
      url: url || 'https://www.youtube.com/channel/' + channelId,
      handle: '',
      icon: icon
    };
  }

  // Discover all subscribed channels from a document (e.g. YouTube's
  // subscriptions page). Deduplicates by stable channel identity.
  function discoverSubscriptions(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const entries = doc.querySelectorAll(SELECTORS.channelEntry);
    const results = [];
    const seen = new Set();

    for (const el of entries) {
      const info = extractChannelFromElement(el);
      if (info && info.id && !seen.has(info.id)) {
        seen.add(info.id);
        results.push(info);
      }
    }
    return results;
  }

  // Check whether a URL points to YouTube's subscriptions page.
  function isSubscriptionsPageUrl(url) {
    try {
      const u = new URL(url, 'https://www.youtube.com');
      return SUBSCRIPTIONS_PATHS.includes(u.pathname);
    } catch (e) {
      return false;
    }
  }

  // Repeatedly scroll and discover to handle YouTube's lazy-loaded lists.
  // Returns all unique channels found across scrolls.
  // options: { maxScrolls, scrollDelay, signal (AbortSignal for cancellation),
  //           alreadySeen (Set of channel IDs already known) }
  async function scrollAndDiscover(doc, options = {}) {
    const maxScrolls = Math.max(1, options.maxScrolls || 5);
    const scrollDelay = options.scrollDelay !== undefined ? options.scrollDelay : 400;
    const signal = options.signal;
    const alreadySeen = options.alreadySeen || new Set();
    const allResults = [];
    const seen = new Set(alreadySeen);
    let emptyScrolls = 0;

    const scrollable = doc.scrollingElement || doc.documentElement || doc.body;

    for (let i = 0; i < maxScrolls; i++) {
      // Honor cancellation.
      if (signal && signal.aborted) break;

      const results = discoverSubscriptions(doc);
      let newFound = 0;
      for (const r of results) {
        if (signal && signal.aborted) break;
        if (!seen.has(r.id)) {
          seen.add(r.id);
          allResults.push(r);
          newFound++;
        }
      }

      // Stop early if no new results on two consecutive scrolls (page exhausted).
      if (newFound === 0) {
        emptyScrolls++;
        if (emptyScrolls >= 2) break;
      } else {
        emptyScrolls = 0;
      }
      if (i === maxScrolls - 1) break;

      const before = scrollable.scrollTop;
      scrollable.scrollTop = scrollable.scrollHeight;

      await new Promise((resolve) => setTimeout(resolve, scrollDelay));

      if (signal && signal.aborted) break;

      const after = scrollable.scrollTop;
      if (after === before && i > 0) break;
    }

    return allResults;
  }

  return {
    SUBSCRIPTIONS_PATHS,
    SELECTORS,
    extractChannelIdFromUrl,
    extractChannelFromElement,
    discoverSubscriptions,
    isSubscriptionsPageUrl,
    scrollAndDiscover
  };
});
