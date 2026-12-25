// ai.js - TubeNexus AI Intelligence Center engine (Gemini REST v1beta + local fallback).
// Original implementation. API keys are passed via x-goog-api-key header per official Gemini API docs,
// never placed in URLs, logs, content scripts, or exported backups.

import './core.js';

const Core = globalThis.MyTubeCore;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

function makeAIError(message, code, status) {
  const err = new Error(message);
  err.code = code;
  if (status != null) err.status = status;
  return err;
}

function classifyHttpError(status, bodyText) {
  const lower = String(bodyText || '').toLowerCase();
  if (status === 401 || status === 403 ||
      (status === 400 && (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('invalid api key')))) {
    return makeAIError('Invalid Gemini API key (HTTP ' + status + ')', 'INVALID_API_KEY', status);
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return makeAIError('Gemini API rate limit exceeded (HTTP ' + status + ')', 'RATE_LIMITED', status);
  }
  return makeAIError('HTTP ' + status + (bodyText ? ' ' + String(bodyText).slice(0, 300) : ''), 'HTTP_ERROR', status);
}

function sleepWithAbort(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(makeAIError('AI categorization cancelled', 'ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(makeAIError('AI categorization cancelled', 'ABORTED'));
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function maskKey(key) {
  if (!key) return '';
  if (key.length <= 6) return '\u2022'.repeat(key.length);
  return key.slice(0, 3) + '\u2022'.repeat(key.length - 6) + key.slice(-3);
}

async function fetchGeminiModels(apiKey, opts) {
  const o = opts || {};
  const fetchFn = o.fetchImpl || globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) throw makeAIError('API key is required', 'INVALID_API_KEY');
  if (o.signal && o.signal.aborted) throw makeAIError('Request cancelled', 'ABORTED');

  const res = await fetchFn(GEMINI_API_BASE + '/models', {
    method: 'GET',
    headers: { 'x-goog-api-key': String(apiKey).trim() },
    signal: o.signal
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw classifyHttpError(res.status, txt);
  }
  const data = await res.json();
  const models = (data.models || []).filter((m) => {
    const methods = m.supportedGenerationMethods || m.supported_actions || [];
    return methods.includes('generateContent');
  }).map((m) => ({
    id: String(m.name || '').replace(/^models\//, ''),
    name: m.displayName || m.display_name || m.name
  }));
  if (!models.length) throw makeAIError('No generateContent-capable models found', 'NO_MODELS');
  return models;
}

async function testGeminiConnection(apiKey, model, opts) {
  const o = opts || {};
  const fetchFn = o.fetchImpl || globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) throw makeAIError('API key is required', 'INVALID_API_KEY');
  const m = model || 'gemini-2.5-flash';
  const body = {
    contents: [{ parts: [{ text: 'Reply with exactly: OK' }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 16 }
  };
  const res = await fetchFn(GEMINI_API_BASE + '/models/' + encodeURIComponent(m) + ':generateContent', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': String(apiKey).trim()
    },
    body: JSON.stringify(body),
    signal: o.signal
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw classifyHttpError(res.status, txt);
  }
  const data = await res.json();
  const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  return Array.isArray(parts) ? parts.map((p) => p.text || '').join('') : '';
}

function buildAIPrompt(channel, lang, instructions) {
  const langNames = { en: 'English', ta: 'Tamil', si: 'Sinhala' };
  const ln = langNames[lang] || 'English';
  return [
    'You are a YouTube channel categorization assistant.',
    'Reply ONLY with a JSON object like {"categories":["..."],"tags":[{"name":"","color":"#hex"}],"groups":["..."]}.',
    'Classify this channel into 1-3 categories. Allowed categories:',
    '🤖 Artificial Intelligence, 💻 Programming, 🔧 Electronics & Repair, 🎬 Creative Media, 🎨 3D Design,',
    '📚 Education, 🔬 Science, 🌱 Gardening, 🎵 Music, 🎮 Gaming. Channels may belong to multiple categories.',
    'Generate 1-3 smart tags with names and hex colors.',
    'Suggest 1-3 nested group names.',
    'Respond in ' + ln + '.',
    'Channel: ' + (channel.title || '') + ' | ' + (channel.handle || '') + ' | ' + (channel.url || ''),
    instructions ? 'User instructions: ' + instructions : ''
  ].join('\n');
}

function parseAIOutput(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw makeAIError('Empty AI response', 'INVALID_AI_RESPONSE');
  }
  let json = text.trim();
  const fence = json.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) json = fence[1].trim();
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start >= 0 && end > start) json = json.slice(start, end + 1);
  let obj;
  try {
    obj = JSON.parse(json);
  } catch (e) {
    throw makeAIError('Invalid AI JSON output', 'INVALID_AI_RESPONSE');
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !Array.isArray(obj.categories)) {
    throw makeAIError('Invalid AI structured response: categories array required', 'INVALID_AI_RESPONSE');
  }
  return {
    categories: obj.categories.filter((c) => typeof c === 'string' && c.trim()),
    tags: Array.isArray(obj.tags) ? obj.tags.filter((t) => t && (typeof t === 'string' || typeof t.name === 'string')) : [],
    groups: Array.isArray(obj.groups) ? obj.groups.filter((g) => typeof g === 'string' && g.trim()) : []
  };
}

async function callGeminiGenerate(model, apiKey, prompt, opts) {
  const o = opts || {};
  const fetchFn = o.fetchImpl || globalThis.fetch;
  if (!apiKey || !String(apiKey).trim()) throw makeAIError('API key is required', 'INVALID_API_KEY');
  if (o.signal && o.signal.aborted) throw makeAIError('AI categorization cancelled', 'ABORTED');

  const maxRetries = Number.isFinite(o.maxRetries) ? o.maxRetries : 2;
  const baseDelayMs = Number.isFinite(o.retryDelayMs) ? o.retryDelayMs : 1000;

  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 400,
      response_mime_type: 'application/json'
    }
  };

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (o.signal && o.signal.aborted) throw makeAIError('AI categorization cancelled', 'ABORTED');

    const res = await fetchFn(GEMINI_API_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': String(apiKey).trim()
      },
      body: JSON.stringify(body),
      signal: o.signal
    });

    if (res.ok) {
      const data = await res.json();
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      const text = Array.isArray(parts) ? parts.map((p) => p.text || '').join('') : '';
      return parseAIOutput(text);
    }

    const txt = await res.text().catch(() => '');
    const err = classifyHttpError(res.status, txt);
    if (err.code === 'RATE_LIMITED' && attempt < maxRetries) {
      const retryAfter = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('retry-after')) : NaN;
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : baseDelayMs * Math.pow(2, attempt);
      await sleepWithAbort(waitMs, o.signal);
      continue;
    }
    throw err;
  }
}

function categorizeChannelLocally(channel, instructions) {
  const hay = ((channel.title || '') + ' ' + (channel.handle || '') + ' ' + (channel.url || '') + ' ' + (instructions || '')).toLowerCase();
  const rules = [
    { name: '🤖 Artificial Intelligence', patterns: ['ai', 'artificial intelligence', 'machine learning', 'llm', 'neural'] },
    { name: '💻 Programming', patterns: ['programming', 'coding', 'tutorial', 'javascript', 'python', 'react', 'developer'] },
    { name: '🔧 Electronics & Repair', patterns: ['electronics', 'repair', 'soldering', 'arduino', 'circuit', 'hardware'] },
    { name: '🎬 Creative Media', patterns: ['video', 'film', 'cinema', 'editing', 'photography', 'creative'] },
    { name: '🎨 3D Design', patterns: ['3d', 'blender', 'cad', 'modeling', 'render'] },
    { name: '📚 Education', patterns: ['education', 'learn', 'course', 'lecture', 'school', 'university'] },
    { name: '🔬 Science', patterns: ['science', 'physics', 'chemistry', 'biology', 'research', 'space'] },
    { name: '🌱 Gardening', patterns: ['garden', 'plant', 'growing', 'greenery'] },
    { name: '🎵 Music', patterns: ['music', 'song', 'album', 'artist', 'concert'] },
    { name: '🎮 Gaming', patterns: ['game', 'gaming', 'gameplay', 'esports'] }
  ];
  const cats = rules.filter((r) => r.patterns.some((p) => hay.includes(p))).map((r) => r.name);
  return { categories: cats.length ? cats : ['📚 Education'], tags: [], groups: [] };
}

function cacheKeyForChannel(channel, lang, instructions) {
  return [channel.id || '', channel.title || '', channel.handle || '', lang || 'en', instructions || ''].join('|');
}

async function categorizeChannelsBatch(opts) {
  const o = opts || {};
  const channels = Array.isArray(o.channels) ? o.channels : Object.values(o.channels || {});
  const batchSize = Math.max(1, Number(o.batchSize || 25));
  const lang = o.lang || 'en';
  const instructions = o.instructions || '';
  const model = o.model;
  const apiKey = o.apiKey;
  const signal = o.signal;
  const fallbackOnError = o.fallbackOnError !== false;
  const suggestions = [];
  const usage = { cached: 0, categorized: 0, fallback: 0 };
  let processed = 0;

  for (let i = 0; i < channels.length; i += batchSize) {
    if (signal && signal.aborted) break;
    const batch = channels.slice(i, i + batchSize);
    for (const ch of batch) {
      if (signal && signal.aborted) break;
      const key = cacheKeyForChannel(ch, lang, instructions);
      if (ch.aiCategorized && (!ch.aiCacheKey || ch.aiCacheKey === key)) {
        usage.cached++;
        continue;
      }
      let result;
      try {
        const prompt = buildAIPrompt(ch, lang, instructions);
        result = await callGeminiGenerate(model, apiKey, prompt, {
          fetchImpl: o.fetchImpl,
          signal,
          maxRetries: o.maxRetries,
          retryDelayMs: o.retryDelayMs
        });
        usage.categorized++;
      } catch (err) {
        if (err && (err.code === 'ABORTED' || err.name === 'AbortError')) {
          return { suggestions, usage, aborted: true };
        }
        if (err && err.code === 'INVALID_API_KEY') {
          throw err;
        }
        if (!fallbackOnError) throw err;
        result = categorizeChannelLocally(ch, instructions);
        usage.fallback++;
      }
      suggestions.push({ channelId: ch.id, title: ch.title, handle: ch.handle, cacheKey: key, ...result });
      processed++;
      if (typeof o.onProgress === 'function') o.onProgress(processed, channels.length, ch);
    }
  }

  return { suggestions, usage, aborted: Boolean(signal && signal.aborted) };
}

function applyApprovedSuggestions(data, suggestions, approvedIds, opts) {
  const o = opts || {};
  const idSet = new Set(approvedIds || []);
  let applied = 0;

  const ensureTag = (ch, name, color) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    let tag = Object.values(data.tags).find((t) => t.name === clean);
    if (!tag) {
      const safeCol = /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? color : '#845EC2';
      tag = { id: Core.uid('tag'), name: clean, color: safeCol, channelIds: [] };
      data.tags[tag.id] = tag;
    }
    if (!ch.tags.includes(tag.id)) ch.tags.push(tag.id);
    if (!tag.channelIds.includes(ch.id)) tag.channelIds.push(ch.id);
  };

  for (const id of idSet) {
    const ch = data.channels[id];
    if (!ch) continue;
    const suggestion = (suggestions || []).find((s) => s.channelId === id);
    if (!suggestion) continue;

    // Preserve all existing manual groups and tags; only add approved AI tags/groups.
    if (!Array.isArray(ch.groups)) ch.groups = [];
    if (!Array.isArray(ch.tags)) ch.tags = [];

    for (const cat of suggestion.categories || []) {
      ensureTag(ch, cat, '#845EC2');
    }
    for (const st of suggestion.tags || []) {
      if (typeof st === 'string') ensureTag(ch, st, '#00D2FC');
      else if (st && st.name) ensureTag(ch, st.name, st.color || '#00D2FC');
    }
    if (o.applyGroups) {
      for (const gName of suggestion.groups || []) {
        const cleanGroup = String(gName || '').trim();
        if (!cleanGroup) continue;
        let grp = Object.values(data.groups).find((g) => g.name.toLowerCase() === cleanGroup.toLowerCase());
        if (!grp) {
          const gid = Core.createGroup(data, cleanGroup, null);
          grp = data.groups[gid];
        }
        if (grp) Core.addChannelToGroup(data, ch.id, grp.id);
      }
    }
    ch.aiCategorized = true;
    ch.aiCacheKey = suggestion.cacheKey || cacheKeyForChannel(ch, o.lang, o.instructions);
    applied++;
  }
  return applied;
}

export {
  GEMINI_API_BASE,
  maskKey,
  fetchGeminiModels,
  testGeminiConnection,
  buildAIPrompt,
  parseAIOutput,
  callGeminiGenerate,
  categorizeChannelLocally,
  cacheKeyForChannel,
  categorizeChannelsBatch,
  applyApprovedSuggestions
};
