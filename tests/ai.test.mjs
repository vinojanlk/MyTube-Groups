// tests/ai.test.mjs - Dedicated AI Intelligence Center & backup key-exclusion tests.
import test from 'node:test';
import assert from 'node:assert';

import '../build/core.js';
import {
  GEMINI_API_BASE,
  fetchGeminiModels,
  parseAIOutput,
  callGeminiGenerate,
  cacheKeyForChannel,
  categorizeChannelsBatch,
  applyApprovedSuggestions
} from '../build/ai.js';

const Core = globalThis.MyTubeCore;

function mockResponse(status, bodyObj, headersObj = {}) {
  const text = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const k = Object.keys(headersObj).find((h) => h.toLowerCase() === name.toLowerCase());
        return k ? headersObj[k] : null;
      }
    },
    async json() { return JSON.parse(text); },
    async text() { return text; }
  };
}

test('AI: Gemini requests use official v1beta endpoint and x-goog-api-key header', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    if (url.endsWith('/models')) {
      return mockResponse(200, {
        models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] }]
      });
    }
    return mockResponse(200, {
      candidates: [{ content: { parts: [{ text: JSON.stringify({ categories: ['💻 Programming'], tags: [], groups: ['Dev'] }) }] } }]
    });
  };

  const models = await fetchGeminiModels('test-secret-key', { fetchImpl });
  assert.deepStrictEqual(models, [{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' }]);
  assert.strictEqual(seen[0].url, GEMINI_API_BASE + '/models');
  assert.strictEqual(seen[0].init.headers['x-goog-api-key'], 'test-secret-key');
  assert.ok(!seen[0].url.includes('test-secret-key'), 'API key must not be placed in URL');

  await callGeminiGenerate('gemini-2.5-flash', 'test-secret-key', 'Categorize', { fetchImpl });
  assert.strictEqual(seen[1].url, GEMINI_API_BASE + '/models/gemini-2.5-flash:generateContent');
  assert.strictEqual(seen[1].init.headers['x-goog-api-key'], 'test-secret-key');
  const payload = JSON.parse(seen[1].init.body);
  assert.strictEqual(payload.generationConfig.response_mime_type, 'application/json');
});

test('AI: invalid API key fails fast with INVALID_API_KEY', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return mockResponse(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
  };

  await assert.rejects(
    () => fetchGeminiModels('bad-key', { fetchImpl }),
    (err) => err && err.code === 'INVALID_API_KEY'
  );

  await assert.rejects(
    () => categorizeChannelsBatch({
      channels: [
        { id: 'UC1', title: 'Ch1', handle: '@ch1' },
        { id: 'UC2', title: 'Ch2', handle: '@ch2' }
      ],
      apiKey: 'bad-key',
      model: 'gemini-2.5-flash',
      fetchImpl
    }),
    (err) => err && err.code === 'INVALID_API_KEY'
  );
  assert.strictEqual(calls, 2, 'must fail fast on first channel instead of calling for remaining channels');
});

test('AI: invalid structured AI responses are rejected', async () => {
  assert.throws(() => parseAIOutput(''), (err) => err && err.code === 'INVALID_AI_RESPONSE');
  assert.throws(() => parseAIOutput('not json at all'), (err) => err && err.code === 'INVALID_AI_RESPONSE');
  assert.throws(() => parseAIOutput('[]'), (err) => err && err.code === 'INVALID_AI_RESPONSE');
  assert.throws(() => parseAIOutput('{"tags":[]}'), (err) => err && err.code === 'INVALID_AI_RESPONSE');

  const fetchImpl = async () => mockResponse(200, {
    candidates: [{ content: { parts: [{ text: '{"wrongField": 123}' }] } }]
  });
  await assert.rejects(
    () => callGeminiGenerate('gemini-2.5-flash', 'key', 'prompt', { fetchImpl }),
    (err) => err && err.code === 'INVALID_AI_RESPONSE'
  );
});

test('AI: rate limiting (HTTP 429) retries with backoff and surfaces RATE_LIMITED when exhausted', async () => {
  let attempts = 0;
  const fetchRecover = async () => {
    attempts++;
    if (attempts === 1) {
      return mockResponse(429, { error: { status: 'RESOURCE_EXHAUSTED' } });
    }
    return mockResponse(200, {
      candidates: [{ content: { parts: [{ text: '{"categories":["🔬 Science"],"tags":[],"groups":[]}' }] } }]
    });
  };

  const ok = await callGeminiGenerate('gemini-2.5-flash', 'key', 'prompt', {
    fetchImpl: fetchRecover,
    maxRetries: 2,
    retryDelayMs: 1
  });
  assert.strictEqual(attempts, 2);
  assert.deepStrictEqual(ok.categories, ['🔬 Science']);

  const fetchAlways429 = async () => mockResponse(429, { error: { status: 'RESOURCE_EXHAUSTED' } });
  await assert.rejects(
    () => callGeminiGenerate('gemini-2.5-flash', 'key', 'prompt', {
      fetchImpl: fetchAlways429,
      maxRetries: 1,
      retryDelayMs: 1
    }),
    (err) => err && err.code === 'RATE_LIMITED'
  );
});

test('AI: cancellation via AbortSignal stops batch processing', async () => {
  const controller = new AbortController();
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls++;
    if (init && init.signal && init.signal.aborted) {
      const e = new Error('Aborted');
      e.name = 'AbortError';
      throw e;
    }
    controller.abort();
    return mockResponse(200, {
      candidates: [{ content: { parts: [{ text: '{"categories":["🎮 Gaming"],"tags":[],"groups":[]}' }] } }]
    });
  };

  const res = await categorizeChannelsBatch({
    channels: [
      { id: 'UC1', title: 'Ch1' },
      { id: 'UC2', title: 'Ch2' },
      { id: 'UC3', title: 'Ch3' }
    ],
    apiKey: 'key',
    model: 'gemini-2.5-flash',
    signal: controller.signal,
    fetchImpl
  });

  assert.strictEqual(calls, 1, 'must stop immediately after abort');
  assert.strictEqual(res.aborted, true);
  assert.strictEqual(res.suggestions.length, 1);
});

test('AI: classification caching skips already-categorized unchanged channels', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return mockResponse(200, {
      candidates: [{ content: { parts: [{ text: '{"categories":["🎵 Music"],"tags":[],"groups":[]}' }] } }]
    });
  };

  const cachedChannel = { id: 'UC1', title: 'Cached Ch', handle: '@cached', aiCategorized: true };
  cachedChannel.aiCacheKey = cacheKeyForChannel(cachedChannel, 'en', '');

  const uncategorizedChannel = { id: 'UC2', title: 'New Ch', handle: '@new', aiCategorized: false };

  const res = await categorizeChannelsBatch({
    channels: [cachedChannel, uncategorizedChannel],
    apiKey: 'key',
    model: 'gemini-2.5-flash',
    lang: 'en',
    instructions: '',
    fetchImpl
  });

  assert.strictEqual(calls, 1, 'only uncategorized channel should call Gemini');
  assert.strictEqual(res.usage.cached, 1);
  assert.strictEqual(res.usage.categorized, 1);
  assert.strictEqual(res.suggestions.length, 1);
  assert.strictEqual(res.suggestions[0].channelId, 'UC2');
});

test('AI: manual category/group/tag assignments are preserved when applying AI suggestions', () => {
  const data = Core.emptyData();
  const manualGroupId = Core.createGroup(data, 'My Manual Group');
  const manualTagId = Core.createTag(data, 'Manual Tag', '#00ff00');
  Core.upsertChannel(data, { id: 'UC1', title: 'Test Channel', handle: '@test' });
  Core.addChannelToGroup(data, 'UC1', manualGroupId);
  Core.toggleChannelTag(data, 'UC1', manualTagId);

  const suggestions = [{
    channelId: 'UC1',
    categories: ['💻 Programming'],
    tags: [],
    groups: ['AI Suggested Group']
  }];

  const applied = applyApprovedSuggestions(data, suggestions, ['UC1'], { lang: 'en', instructions: '' });
  assert.strictEqual(applied, 1);

  const ch = data.channels.UC1;
  assert.deepStrictEqual(ch.groups, [manualGroupId], 'manual group assignment must remain untouched');
  assert.ok(ch.tags.includes(manualTagId), 'manual tag must remain untouched');
  assert.strictEqual(ch.aiCategorized, true);
  assert.ok(Object.values(data.tags).some((t) => t.name === '💻 Programming' && ch.tags.includes(t.id)));
});

test('AI: API keys are excluded from every JSON backup including nested settings.ai', () => {
  const data = Core.emptyData();
  Core.upsertChannel(data, { id: 'UC1', title: 'Channel 1' });
  data.settings.ai = {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    apiKey: 'AIzaSySecretKeyDoNotExport12345',
    lang: 'en',
    batchSize: 25,
    instructions: 'Categorize carefully'
  };
  data.settings.apiKey = 'TopLevelSecretKey999';
  data.settings.aiConsent = true;

  const exported = Core.exportJson(data);
  assert.ok(!exported.includes('AIzaSySecretKeyDoNotExport12345'), 'nested settings.ai.apiKey must be stripped');
  assert.ok(!exported.includes('TopLevelSecretKey999'), 'top-level apiKey must be stripped');

  const parsed = JSON.parse(exported);
  assert.strictEqual(parsed.settings.ai.apiKey, undefined);
  assert.strictEqual(parsed.settings.apiKey, undefined);
  assert.strictEqual(parsed.settings.ai.model, 'gemini-2.5-flash', 'non-secret AI settings must be preserved');

  // Importing a sanitized backup in merge mode must preserve the local user API key.
  const merged = Core.importJson(data, exported, 'merge');
  assert.strictEqual(merged.settings.ai.apiKey, 'AIzaSySecretKeyDoNotExport12345');
});
