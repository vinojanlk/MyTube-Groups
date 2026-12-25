// tests/smart-filters-radar.test.mjs - Unlimited Smart Filters, Channel Radar, AI integration & 1,000+ scale tests.
import test from 'node:test';
import assert from 'node:assert';

import '../build/core.js';
import { applyApprovedSuggestions } from '../build/ai.js';

const Core = globalThis.MyTubeCore;

const NOW = Date.UTC(2026, 11, 25, 0, 0, 0);
const DAY_MS = 86400000;

const sampleChannels = {
  UC1: { id: 'UC1', title: 'Alpha AI', handle: '@alpha', groups: ['g1', 'g2'], tags: ['t1', 't2'], lastPublishedAt: NOW - 3 * DAY_MS, aiCategorized: true },
  UC2: { id: 'UC2', title: 'Beta Coding', handle: '@beta', groups: ['g1'], tags: ['t1'], lastPublishedAt: NOW - 30 * DAY_MS, aiCategorized: false },
  UC3: { id: 'UC3', title: 'Gamma Retro', handle: '@gamma', groups: [], tags: [], lastPublishedAt: NOW - 120 * DAY_MS, aiCategorized: false },
  UC4: { id: 'UC4', title: 'Delta Mystery', handle: '@delta', groups: ['g2'], tags: ['t3'], lastPublishedAt: null, aiCategorized: true },
  UC5: { id: 'UC5', title: 'Epsilon Override', handle: '@epsilon', groups: [], tags: ['t2'], lastPublishedAt: null, statusOverride: 'active', aiCategorized: false }
};

test('Smart Filters: unlimited tags & groups with ANY (OR) and ALL (AND) matching', () => {
  // ANY tag match
  const anyTag = Core.filterChannels(sampleChannels, { tagIds: ['t1', 't3'], tagMode: 'any' });
  assert.deepStrictEqual(anyTag.map((c) => c.id), ['UC1', 'UC2', 'UC4']);

  // ALL tag match
  const allTag = Core.filterChannels(sampleChannels, { tagIds: ['t1', 't2'], tagMode: 'all' });
  assert.deepStrictEqual(allTag.map((c) => c.id), ['UC1']);

  // ANY group match
  const anyGroup = Core.filterChannels(sampleChannels, { groupIds: ['g1', 'g2'], groupMode: 'any' });
  assert.deepStrictEqual(anyGroup.map((c) => c.id), ['UC1', 'UC2', 'UC4']);

  // ALL group match
  const allGroup = Core.filterChannels(sampleChannels, { groupIds: ['g1', 'g2'], groupMode: 'all' });
  assert.deepStrictEqual(allGroup.map((c) => c.id), ['UC1']);
});

test('Smart Filters: NOT exclusion, unassignedOnly, and uncategorizedOnly', () => {
  const notTag = Core.filterChannels(sampleChannels, { tagIds: ['t1'], excludeTagIds: ['t2'] });
  assert.deepStrictEqual(notTag.map((c) => c.id), ['UC2']);

  const notGroup = Core.filterChannels(sampleChannels, { groupIds: ['g1'], excludeGroupIds: ['g2'] });
  assert.deepStrictEqual(notGroup.map((c) => c.id), ['UC2']);

  const unassigned = Core.filterChannels(sampleChannels, { unassignedOnly: true });
  assert.deepStrictEqual(unassigned.map((c) => c.id), ['UC5', 'UC3']);

  const uncategorized = Core.filterChannels(sampleChannels, { uncategorizedOnly: true });
  assert.deepStrictEqual(uncategorized.map((c) => c.id), ['UC3']);
});

test('Channel Radar: resolves Active, Quiet, Inactive, Unknown without fabricating data', () => {
  assert.strictEqual(Core.resolveChannelStatus(sampleChannels.UC1, null, NOW).id, 'active');
  assert.strictEqual(Core.resolveChannelStatus(sampleChannels.UC2, null, NOW).id, 'quiet');
  assert.strictEqual(Core.resolveChannelStatus(sampleChannels.UC3, null, NOW).id, 'inactive');
  // Missing lastPublishedAt must stay Unknown (never fabricated)
  assert.strictEqual(Core.resolveChannelStatus(sampleChannels.UC4, null, NOW).id, 'unknown');
  // Channel-specific override takes precedence
  const ov = Core.resolveChannelStatus(sampleChannels.UC5, null, NOW);
  assert.strictEqual(ov.id, 'active');
  assert.strictEqual(ov.isOverride, true);
});

test('Channel Radar: custom thresholds, custom names/colors, status filtering and sorting', () => {
  const customRadar = {
    activeDays: 5,
    quietDays: 20,
    statuses: {
      active: { label: 'Hot', color: '#00ffaa' },
      quiet: { label: 'Warm', color: '#ffaa00' },
      inactive: { label: 'Cold', color: '#ff0055' },
      unknown: { label: 'Unverified', color: '#888888' }
    }
  };

  const s1 = Core.resolveChannelStatus(sampleChannels.UC1, customRadar, NOW);
  assert.strictEqual(s1.id, 'active');
  assert.strictEqual(s1.label, 'Hot');
  assert.strictEqual(s1.color, '#00ffaa');

  // UC2 is 30 days old -> with quietDays=20 it becomes inactive ('Cold')
  const s2 = Core.resolveChannelStatus(sampleChannels.UC2, customRadar, NOW);
  assert.strictEqual(s2.id, 'inactive');
  assert.strictEqual(s2.label, 'Cold');

  const activeOnly = Core.filterChannels(sampleChannels, { statusIds: ['active'], radarConfig: customRadar, now: NOW });
  assert.deepStrictEqual(activeOnly.map((c) => c.id), ['UC1', 'UC5']);

  const sortedByStatus = Core.filterChannels(sampleChannels, { sort: 'status', radarConfig: customRadar, now: NOW });
  assert.deepStrictEqual(sortedByStatus.map((c) => c.id), ['UC1', 'UC5', 'UC2', 'UC3', 'UC4']);
});

test('AI Integration: approved smart tags and suggested groups preserve manual assignments', () => {
  const data = Core.emptyData();
  const manualG = Core.createGroup(data, 'Manual Favorites');
  const manualT = Core.createTag(data, 'Manual Tag', '#ff00ff');
  Core.upsertChannel(data, { id: 'UC1', title: 'Alpha AI' });
  Core.addChannelToGroup(data, 'UC1', manualG);
  Core.toggleChannelTag(data, 'UC1', manualT);

  const suggestions = [{
    channelId: 'UC1',
    categories: ['🤖 Artificial Intelligence'],
    tags: [{ name: 'LLMs', color: '#00D2FC' }],
    groups: ['AI Research']
  }];

  const applied = applyApprovedSuggestions(data, suggestions, ['UC1'], {
    lang: 'en',
    instructions: '',
    applyGroups: true
  });
  assert.strictEqual(applied, 1);

  const ch = data.channels.UC1;
  assert.ok(ch.groups.includes(manualG), 'manual group preserved');
  assert.ok(ch.tags.includes(manualT), 'manual tag preserved');
  assert.ok(Object.values(data.groups).some((g) => g.name === 'AI Research' && ch.groups.includes(g.id)), 'suggested group created and assigned');
  assert.ok(Object.values(data.tags).some((t) => t.name === 'LLMs' && ch.tags.includes(t.id)), 'smart tag created and assigned');
});

test('Scale: Smart Filters & Channel Radar filter 1,200 channels quickly and accurately', () => {
  const many = {};
  for (let i = 0; i < 1200; i++) {
    const id = 'UC_' + String(i).padStart(4, '0');
    many[id] = {
      id,
      title: 'Channel ' + i,
      groups: i % 3 === 0 ? ['g1'] : (i % 3 === 1 ? ['g2'] : []),
      tags: i % 2 === 0 ? ['t1', 't2'] : ['t3'],
      lastPublishedAt: i % 4 === 0 ? NOW - 2 * DAY_MS : (i % 4 === 1 ? NOW - 30 * DAY_MS : null),
      aiCategorized: i % 5 === 0
    };
  }

  const t0 = performance.now();
  const out = Core.filterChannels(many, {
    tagIds: ['t1', 't2'],
    tagMode: 'all',
    excludeGroupIds: ['g2'],
    statusIds: ['active'],
    sort: 'status',
    now: NOW
  });
  const elapsedMs = performance.now() - t0;

  assert.ok(out.length > 0);
  assert.ok(out.every((c) => c.tags.includes('t1') && c.tags.includes('t2') && !c.groups.includes('g2')));
  assert.ok(elapsedMs < 250, '1,200-channel filter took too long: ' + elapsedMs.toFixed(1) + 'ms');
});
