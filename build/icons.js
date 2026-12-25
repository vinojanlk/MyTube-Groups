/* icons.js - TubeNexus AI Icon Studio provider & helpers (UMD: browser, content scripts, Node tests) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.TubeNexusIcons = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB raw input limit
  const MAX_DATA_URL_LENGTH = 150000; // ~110 KB compressed base64 cap for local storage
  const MAX_RECENTS = 16;
  const MAX_FAVORITES = 64;

  const ICON_LICENSES = [
    { name: 'Lucide', license: 'ISC', url: 'https://lucide.dev/license', note: 'Reference stroke geometry style (24x24, 1.8px stroke); no external bundle included.' },
    { name: 'Tabler Icons', license: 'MIT', url: 'https://github.com/tabler/tabler-icons/blob/main/LICENSE', note: 'Compatible MIT open-source icon provider architecture.' },
    { name: 'Iconify API (optional online search)', license: 'MIT (API) / per-set', url: 'https://iconify.design/docs/api/', note: 'Optional on-demand search across licensed icon sets; nothing is fetched unless the user triggers online search.' }
  ];

  // Offline bundled SVG icon library (24x24 stroke paths, original minimal definitions).
  const OFFLINE_ICONS = [
    // General
    { id: 'folder', name: 'Folder', category: 'General', tags: ['group', 'dir', 'collection'], path: 'M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z' },
    { id: 'star', name: 'Star', category: 'General', tags: ['favorite', 'top', 'best'], path: 'M12 3l2.9 6.26L22 10.27l-5 4.87 1.18 6.88L12 18.77l-6.18 3.25L7 15.14 2 10.27l7.1-1.01z' },
    { id: 'heart', name: 'Heart', category: 'General', tags: ['like', 'love', 'fav'], path: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z' },
    { id: 'bookmark', name: 'Bookmark', category: 'General', tags: ['save', 'later', 'watch'], path: 'M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1z' },
    { id: 'tag', name: 'Tag', category: 'General', tags: ['label', 'category'], path: 'M4 10.4V5a1 1 0 0 1 1-1h5.4l8.6 8.6a1.5 1.5 0 0 1 0 2.1l-4.3 4.3a1.5 1.5 0 0 1-2.1 0z' },
    { id: 'flame', name: 'Flame', category: 'General', tags: ['hot', 'trending', 'fire'], path: 'M12 2s5 4 5 9a5 5 0 0 1-10 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 1-7 1-7z' },
    { id: 'zap', name: 'Lightning', category: 'General', tags: ['fast', 'energy', 'power'], path: 'M13 2L4 14h7l-1 8 9-12h-7z' },
    { id: 'compass', name: 'Compass', category: 'General', tags: ['discover', 'explore', 'nav'], path: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4 6l-2 6-6 2 2-6z' },
    { id: 'globe', name: 'Globe', category: 'General', tags: ['world', 'news', 'web'], path: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20' },
    { id: 'clock', name: 'Clock', category: 'General', tags: ['time', 'watch later', 'recent'], path: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 5v5l3 3' },
    { id: 'bell', name: 'Bell', category: 'General', tags: ['alert', 'notify'], path: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9m-4.3 13a2 2 0 0 1-3.4 0' },
    { id: 'home', name: 'Home', category: 'General', tags: ['main', 'house'], path: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z' },
    // Tech & AI
    { id: 'cpu', name: 'CPU / AI', category: 'Tech & AI', tags: ['ai', 'chip', 'processor', 'ml'], path: 'M7 7h10v10H7zM9 1v3m6-3v3M9 20v3m6-3v3M1 9h3m-3 6h3M20 9h3m-3 6h3' },
    { id: 'code', name: 'Code', category: 'Tech & AI', tags: ['programming', 'dev', 'coding'], path: 'M16 18l6-6-6-6M8 6l-6 6 6 6' },
    { id: 'terminal', name: 'Terminal', category: 'Tech & AI', tags: ['cli', 'shell', 'linux'], path: 'M4 17l6-5-6-5m8 11h8' },
    { id: 'database', name: 'Database', category: 'Tech & AI', tags: ['data', 'sql', 'storage'], path: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 6c0 1.7 3.6 3 8 3s8-1.3 8-3M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6' },
    { id: 'wrench', name: 'Wrench', category: 'Tech & AI', tags: ['repair', 'electronics', 'tools', 'diy'], path: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2-2z' },
    { id: 'shield', name: 'Shield', category: 'Tech & AI', tags: ['security', 'privacy', 'cyber'], path: 'M12 2l8 4v6c0 5-3.4 9.5-8 10-4.6-.5-8-5-8-10V6z' },
    { id: 'wifi', name: 'Signal', category: 'Tech & AI', tags: ['network', 'internet', 'wireless'], path: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19h.01M2 9a15 15 0 0 1 20 0' },
    { id: 'bot', name: 'Robot', category: 'Tech & AI', tags: ['ai', 'agent', 'automation'], path: 'M6 9h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zm6-4v4m-3 5h.01m6 0h.01' },
    // Media & Design
    { id: 'film', name: 'Film', category: 'Media & Design', tags: ['video', 'movie', 'cinema'], path: 'M4 4h16v16H4zM8 4v16M16 4v16M4 12h16' },
    { id: 'camera', name: 'Camera', category: 'Media & Design', tags: ['photo', 'photography', 'lens'], path: 'M4 7h4l2-2h4l2 2h4v12H4zm8 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
    { id: 'music', name: 'Music', category: 'Media & Design', tags: ['audio', 'song', 'sound'], path: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z' },
    { id: 'mic', name: 'Microphone', category: 'Media & Design', tags: ['podcast', 'voice', 'talk'], path: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zm-7 10a7 7 0 0 0 14 0m-7 7v3' },
    { id: 'palette', name: 'Palette', category: 'Media & Design', tags: ['art', 'design', 'color', '3d'], path: 'M12 2a10 10 0 1 0 0 20c1.4 0 2-1 2-2 0-.6-.2-1-.6-1.4-.4-.4-.6-.9-.6-1.4 0-1.1.9-2 2-2H17a5 5 0 0 0 5-5c0-4.4-4.5-8.2-10-8.2z' },
    { id: 'box', name: '3D Cube', category: 'Media & Design', tags: ['3d', 'blender', 'model', 'cad'], path: 'M12 2l9 5v10l-9 5-9-5V7zm0 10l9-5m-9 5v10m0-10L3 7' },
    { id: 'headphones', name: 'Headphones', category: 'Media & Design', tags: ['listen', 'music', 'podcast'], path: 'M3 18v-6a9 9 0 0 1 18 0v6M3 18a2 2 0 0 0 2 2h1v-5H5a2 2 0 0 0-2 2zm18 0a2 2 0 0 1-2 2h-1v-5h1a2 2 0 0 1 2 2z' },
    { id: 'play', name: 'Play', category: 'Media & Design', tags: ['video', 'watch', 'stream'], path: 'M5 3l14 9-14 9z' },
    // Science & Education
    { id: 'book', name: 'Book', category: 'Science & Education', tags: ['education', 'learn', 'read', 'study'], path: 'M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zm16 0h-5a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h6z' },
    { id: 'flask', name: 'Flask', category: 'Science & Education', tags: ['science', 'lab', 'chemistry'], path: 'M9 3h6m-5 0v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3' },
    { id: 'atom', name: 'Atom', category: 'Science & Education', tags: ['physics', 'science', 'research'], path: 'M12 12h.01M12 2c3 0 5 4.5 5 10s-2 10-5 10-5-4.5-5-10 2-10 5-10zM2 12c0-3 4.5-5 10-5s10 2 10 5-4.5 5-10 5-10-2-10-5z' },
    { id: 'graduation', name: 'Graduation', category: 'Science & Education', tags: ['school', 'course', 'tutorial'], path: 'M2 9l10-5 10 5-10 5zm4 2.5V16c0 2 2.7 3.5 6 3.5s6-1.5 6-3.5v-4.5' },
    { id: 'lightbulb', name: 'Idea', category: 'Science & Education', tags: ['tips', 'learn', 'insight'], path: 'M9 18h6m-5 3h4M12 2a7 7 0 0 0-4 12.7c.7.5 1 1.3 1 2.1V17h6v-.2c0-.8.3-1.6 1-2.1A7 7 0 0 0 12 2z' },
    { id: 'rocket', name: 'Rocket', category: 'Science & Education', tags: ['space', 'launch', 'startup'], path: 'M12 2c4 3 6 8 6 12l-3 3-3-1-3 1-3-3c0-4 2-9 6-12zM9 17l-2 4 4-2m4-2l2 4-4-2' },
    // Lifestyle
    { id: 'leaf', name: 'Leaf', category: 'Lifestyle', tags: ['garden', 'nature', 'plant', 'eco'], path: 'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10zM2 21c0-3 1.9-5.4 5.1-6C9.5 14.5 12 13 13 12' },
    { id: 'coffee', name: 'Coffee', category: 'Lifestyle', tags: ['food', 'drink', 'vlog'], path: 'M18 8h1a4 4 0 0 1 0 8h-1M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8zm4-5v3m4-3v3m4-3v3' },
    { id: 'car', name: 'Car', category: 'Lifestyle', tags: ['auto', 'travel', 'drive'], path: 'M5 17H3v-5l2-5h14l2 5v5h-2m-12 0a2 2 0 1 0 4 0m6 0a2 2 0 1 0 4 0M7 17h6' },
    { id: 'plane', name: 'Travel', category: 'Lifestyle', tags: ['flight', 'trip', 'world'], path: 'M17.8 19.2L16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2 3 8l6 4-3 3-3-1-1 1 3 2 2 3 1-1-1-3 3-3 4 6z' },
    { id: 'dumbbell', name: 'Fitness', category: 'Lifestyle', tags: ['health', 'gym', 'sport'], path: 'M6.5 6.5l11 11M21 21l-1-1m-17-17L2 2m1 7l6-6m6 18l6-6' },
    { id: 'wallet', name: 'Finance', category: 'Lifestyle', tags: ['money', 'business', 'invest'], path: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm13 5h5' },
    // Gaming & Social
    { id: 'gamepad', name: 'Gamepad', category: 'Gaming & Social', tags: ['game', 'gaming', 'esports'], path: 'M6 12h4m-2-2v4m7-2h.01m3-2h.01M5 6h14a3 3 0 0 1 3 3l1 7a3 3 0 0 1-3 3 3 3 0 0 1-2.5-1.3L16 15H8l-1.5 2.7A3 3 0 0 1 4 19a3 3 0 0 1-3-3l1-7a3 3 0 0 1 3-3z' },
    { id: 'trophy', name: 'Trophy', category: 'Gaming & Social', tags: ['win', 'sports', 'rank'], path: 'M6 9H4a2 2 0 0 1-2-2V5h4m12 4h2a2 2 0 0 0 2-2V5h-4M6 4h12v6a6 6 0 0 1-12 0zm6 12v4m-4 0h8' },
    { id: 'users', name: 'Community', category: 'Gaming & Social', tags: ['people', 'social', 'team'], path: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 10v-2a4 4 0 0 0-3-3.9m-4-12a4 4 0 0 1 0 7.8' },
    { id: 'message', name: 'Chat', category: 'Gaming & Social', tags: ['talk', 'comment', 'podcast'], path: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }
  ];

  const EMOJI_CATEGORIES = {
    'Tech & AI': ['🤖', '💻', '⚡', '🔧', '🛠️', '📡', '🧠', '🔒', '📱', '🖥️'],
    'Media & Creative': ['🎬', '🎨', '🎵', '🎧', '📸', '🎙️', '✏️', '🎭', '📽️', '🎹'],
    'Science & Learning': ['📚', '🔬', '🧪', '🚀', '🌍', '💡', '📐', '🎓', '🔭', '🧬'],
    'Lifestyle & Fun': ['🌱', '🎮', '🏆', '☕', '🍳', '✈️', '🚗', '💪', '💰', '⭐'],
    'Symbols': ['🔥', '❤️', '📌', '🏷️', '📁', '🎯', '✨', '🟢', '🟣', '🔵']
  };

  const OFFLINE_MAP = new Map(OFFLINE_ICONS.map((i) => [i.id, i]));
  const providers = new Map();
  const searchCache = new Map();

  function getCategories() {
    return [...new Set(OFFLINE_ICONS.map((i) => i.category))];
  }

  function registerProvider(id, provider) {
    if (!id || !provider || typeof provider.search !== 'function') {
      throw new Error('Icon provider requires an id and search() function');
    }
    providers.set(String(id), provider);
    searchCache.clear();
  }

  // Built-in offline provider
  registerProvider('offline', {
    name: 'Bundled Library',
    license: 'Original / Lucide-style ISC geometry',
    search(opts) {
      const o = opts || {};
      const q = String(o.query || '').trim().toLowerCase();
      const cat = o.category && o.category !== 'All' ? String(o.category) : '';
      const page = Math.max(1, Number(o.page) || 1);
      const pageSize = Math.max(1, Math.min(100, Number(o.pageSize) || 24));

      const filtered = OFFLINE_ICONS.filter((ic) => {
        if (cat && ic.category !== cat) return false;
        if (!q) return true;
        return ic.name.toLowerCase().includes(q) ||
          ic.id.toLowerCase().includes(q) ||
          ic.category.toLowerCase().includes(q) ||
          (ic.tags || []).some((t) => t.includes(q));
      });

      const start = (page - 1) * pageSize;
      const items = filtered.slice(start, start + pageSize).map((ic) => ({
        value: 'svg:' + ic.id,
        id: ic.id,
        name: ic.name,
        category: ic.category,
        provider: 'offline',
        path: ic.path
      }));
      return {
        items,
        total: filtered.length,
        page,
        pageSize,
        hasMore: start + pageSize < filtered.length,
        provider: 'offline',
        cached: false
      };
    }
  });

  async function searchIcons(opts) {
    const o = opts || {};
    const providerId = o.provider || 'offline';
    const provider = providers.get(providerId);
    if (!provider) throw new Error('Unknown icon provider: ' + providerId);

    const key = JSON.stringify({
      p: providerId,
      q: String(o.query || '').trim().toLowerCase(),
      c: String(o.category || ''),
      pg: Math.max(1, Number(o.page) || 1),
      ps: Math.max(1, Math.min(100, Number(o.pageSize) || 24))
    });

    if (searchCache.has(key)) {
      return Object.assign({}, searchCache.get(key), { cached: true });
    }

    const res = await provider.search(o);
    searchCache.set(key, res);
    return res;
  }

  // Optional online Iconify search (only runs when explicitly requested by the user)
  async function searchIconifyOnline(opts) {
    const o = opts || {};
    const query = String(o.query || '').trim();
    const limit = Math.max(1, Math.min(64, Number(o.pageSize) || 24));
    const start = (Math.max(1, Number(o.page) || 1) - 1) * limit;
    if (!query) return { items: [], total: 0, page: 1, pageSize: limit, hasMore: false, provider: 'iconify', cached: false };

    const cacheKey = 'iconify:' + query.toLowerCase() + ':' + start + ':' + limit;
    if (searchCache.has(cacheKey)) {
      return Object.assign({}, searchCache.get(cacheKey), { cached: true });
    }

    const fetchFn = o.fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== 'function') throw new Error('Network fetch unavailable');

    const url = 'https://api.iconify.design/search?query=' + encodeURIComponent(query) +
      '&limit=' + encodeURIComponent(String(limit)) + '&start=' + encodeURIComponent(String(start));
    const res = await fetchFn(url, { signal: o.signal });
    if (!res.ok) throw new Error('Iconify search failed (HTTP ' + res.status + ')');
    const json = await res.json();
    const icons = Array.isArray(json.icons) ? json.icons : [];
    const total = Number.isFinite(json.total) ? json.total : icons.length;
    const items = icons.map((fullName) => {
      const parts = String(fullName).split(':');
      const prefix = parts[0] || '';
      const name = parts[1] || fullName;
      return {
        value: 'iconify:' + prefix + ':' + name,
        id: fullName,
        name,
        category: prefix,
        provider: 'iconify',
        svgUrl: 'https://api.iconify.design/' + encodeURIComponent(prefix) + '/' + encodeURIComponent(name) + '.svg'
      };
    });
    const out = {
      items,
      total,
      page: Math.max(1, Number(o.page) || 1),
      pageSize: limit,
      hasMore: start + items.length < total,
      provider: 'iconify',
      cached: false
    };
    searchCache.set(cacheKey, out);
    return out;
  }

  function clearSearchCache() {
    searchCache.clear();
  }

  function isValidIconValue(value) {
    if (value === '' || value == null) return true;
    if (typeof value !== 'string') return false;
    if (value.startsWith('svg:')) return OFFLINE_MAP.has(value.slice(4));
    if (value.startsWith('iconify:')) {
      return /^iconify:[a-z0-9-]+:[a-z0-9-]+$/i.test(value);
    }
    if (value.startsWith('data:image/')) {
      if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value)) return false;
      return value.length <= MAX_DATA_URL_LENGTH;
    }
    // Emoji / short unicode glyph (1..12 code units, no HTML/script chars)
    return value.length <= 12 && !/[<>"'`]/.test(value);
  }

  function validateImageFile(file) {
    if (!file || typeof file !== 'object') {
      return { ok: false, error: 'No image file provided.' };
    }
    const type = String(file.type || '').toLowerCase();
    if (!ALLOWED_IMAGE_TYPES.includes(type)) {
      return { ok: false, error: 'Only PNG, JPEG, and WebP images are supported.' };
    }
    const size = Number(file.size);
    if (!Number.isFinite(size) || size <= 0) {
      return { ok: false, error: 'Image file appears to be empty.' };
    }
    if (size > MAX_UPLOAD_BYTES) {
      return { ok: false, error: 'Image must be 2 MB or smaller.' };
    }
    return { ok: true, type, size };
  }

  // Client-side resize & compress to local data URL (no external upload service).
  async function compressImageToDataUrl(file, opts) {
    const check = validateImageFile(file);
    if (!check.ok) throw new Error(check.error);

    const o = opts || {};
    const maxSize = Math.max(16, Math.min(128, Number(o.maxSize) || 64));
    const quality = Number.isFinite(o.quality) ? Math.max(0.4, Math.min(0.95, o.quality)) : 0.82;

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid or corrupted image.'));
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            const scale = Math.min(1, maxSize / Math.max(img.width || 1, img.height || 1));
            canvas.width = Math.max(1, Math.round((img.width || maxSize) * scale));
            canvas.height = Math.max(1, Math.round((img.height || maxSize) * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Canvas unavailable.');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            let out = canvas.toDataURL('image/webp', quality);
            if (!out.startsWith('data:image/webp')) {
              out = canvas.toDataURL('image/png');
            }
            if (out.length > MAX_DATA_URL_LENGTH) {
              out = canvas.toDataURL('image/jpeg', 0.7);
            }
            if (out.length > MAX_DATA_URL_LENGTH) {
              reject(new Error('Compressed image is still too large for local storage.'));
              return;
            }
            resolve(out);
          } catch (err) {
            reject(err);
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function escHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function safeHex(color) {
    return /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? String(color) : '';
  }

  // Render any group icon value into safe inline HTML markup.
  function renderIconMarkup(iconValue, opts) {
    const o = opts || {};
    if (o.hidden) return '';
    const size = Math.max(10, Math.min(64, Number(o.size) || 16));
    const color = safeHex(o.color);
    const val = typeof iconValue === 'string' ? iconValue : '';
    const cls = escHtml(o.className || 'tn-group-icon');
    const style = color ? ' style="color:' + escHtml(color) + '"' : '';

    if (!val) {
      if (o.fallback === false) return '';
      const def = OFFLINE_MAP.get('folder');
      return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" class="' + cls + ' tn-ico-svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + style + '><path d="' + def.path + '"/></svg>';
    }
    if (val.startsWith('svg:')) {
      const def = OFFLINE_MAP.get(val.slice(4));
      if (!def) return '';
      return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" class="' + cls + ' tn-ico-svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + style + '><path d="' + def.path + '"/></svg>';
    }
    if (val.startsWith('iconify:')) {
      const parts = val.slice(8).split(':');
      if (parts.length !== 2) return '';
      const url = 'https://api.iconify.design/' + encodeURIComponent(parts[0]) + '/' + encodeURIComponent(parts[1]) + '.svg' +
        (color ? ('?color=' + encodeURIComponent(color)) : '');
      return '<img src="' + escHtml(url) + '" width="' + size + '" height="' + size + '" class="' + cls + ' tn-ico-img" alt="" loading="lazy" referrerpolicy="no-referrer">';
    }
    if (val.startsWith('data:image/')) {
      if (!isValidIconValue(val)) return '';
      return '<img src="' + escHtml(val) + '" width="' + size + '" height="' + size + '" class="' + cls + ' tn-ico-img" alt="">';
    }
    return '<span class="' + cls + ' tn-ico-emoji" aria-hidden="true"' + style + '>' + escHtml(val) + '</span>';
  }

  function recordRecentIcon(settings, iconValue) {
    if (!iconValue || !isValidIconValue(iconValue)) return settings || {};
    const s = Object.assign({}, settings || {});
    const studio = Object.assign({ recents: [], favorites: [] }, s.iconStudio || {});
    const recents = Array.isArray(studio.recents) ? studio.recents.filter((x) => x !== iconValue) : [];
    recents.unshift(iconValue);
    studio.recents = recents.slice(0, MAX_RECENTS);
    s.iconStudio = studio;
    return s;
  }

  function toggleFavoriteIcon(settings, iconValue) {
    if (!iconValue || !isValidIconValue(iconValue)) return { settings: settings || {}, favorited: false };
    const s = Object.assign({}, settings || {});
    const studio = Object.assign({ recents: [], favorites: [] }, s.iconStudio || {});
    const favs = Array.isArray(studio.favorites) ? [...studio.favorites] : [];
    const idx = favs.indexOf(iconValue);
    let favorited = false;
    if (idx >= 0) {
      favs.splice(idx, 1);
    } else {
      favs.unshift(iconValue);
      favorited = true;
    }
    studio.favorites = favs.slice(0, MAX_FAVORITES);
    s.iconStudio = studio;
    return { settings: s, favorited };
  }

  return {
    ALLOWED_IMAGE_TYPES,
    MAX_UPLOAD_BYTES,
    MAX_DATA_URL_LENGTH,
    ICON_LICENSES,
    OFFLINE_ICONS,
    EMOJI_CATEGORIES,
    getCategories,
    registerProvider,
    searchIcons,
    searchIconifyOnline,
    clearSearchCache,
    isValidIconValue,
    validateImageFile,
    compressImageToDataUrl,
    renderIconMarkup,
    recordRecentIcon,
    toggleFavoriteIcon
  };
});
