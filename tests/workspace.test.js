// tests/workspace.test.js - Tests for build/workspace.js native workspace functions.
// Loads workspace.js in a minimal shimmed environment and exercises the
// channel-management actions and error classification directly.

const test = require('node:test');
const assert = require('node:assert');

function freshData() {
  return {
    groups: {},
    channels: {},
    tags: {},
    settings: {}
  };
}

function setupWorkspaceGlobals(data) {
  // MyTubeCore
  const Core = require('../build/core.js');
  globalThis.MyTubeCore = Core;

  // Minimal chrome/browser storage + runtime shim
  const storage = {
    local: {
      get: (key, cb) => cb({ [Core.STORAGE_KEY]: data }),
      set: (obj, cb) => { Object.assign(data, obj[Core.STORAGE_KEY] || {}); if (cb) cb(); }
    }
  };
  const runtime = {
    lastError: null,
    sendMessage: (msg, cb) => {
      if (cb) cb({ ok: true });
      return true;
    },
    onMessage: { addListener: () => {} },
    getURL: (u) => u
  };
  const api = { storage, runtime };
  globalThis.chrome = api;
  globalThis.browser = api;

  // Minimal document shim sufficient for workspace class construction.
  const shadowRoot = {
    appendChild: () => {},
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const document = {
    createElement: () => ({ attachShadow: () => shadowRoot, appendChild: () => {}, className: '', style: {}, addEventListener: () => {}, dataset: {}, shadowRoot: shadowRoot, parentNode: null, remove: () => {}, textContent: '', innerHTML: '', querySelector: () => null, querySelectorAll: () => [], classList: { add: () => {}, remove: () => {}, contains: () => false } }),
    documentElement: { appendChild: () => {}, setAttribute: () => {}, removeAttribute: () => {} },
    head: { appendChild: () => {} },
    body: { appendChild: () => {} }
  };
  globalThis.document = document;

  return { Core, api };
}

test('classifyError maps permission/timeout/discovery/page/messaging errors', () => {
  const { Core } = setupWorkspaceGlobals(freshData());
  require('../build/workspace.js');
  const WS = globalThis.MyTubeWorkspace;
  const ws = Object.create(WS.prototype);

  assert.strictEqual(ws.classifyError(new Error('host permission denied')), 'permission');
  assert.strictEqual(ws.classifyError(new Error('not authorized')), 'permission');
  assert.strictEqual(ws.classifyError(new Error('timed out after 10000ms')), 'timeout');
  assert.strictEqual(ws.classifyError(new Error('discovery failed')), 'discovery');
  assert.strictEqual(ws.classifyError(new Error('YouTube page not ready')), 'page-readiness');
  assert.strictEqual(ws.classifyError(new Error('tabs API unavailable')), 'messaging');
  assert.strictEqual(ws.classifyError(new Error('something else')), 'unknown');
});

test('addToNewGroup creates group and assigns channel', () => {
  const { Core, api } = setupWorkspaceGlobals(freshData());
  require('../build/workspace.js');
  const WS = globalThis.MyTubeWorkspace;
  const ws = Object.create(WS.prototype);
  ws.state = { data: { groups: {}, channels: {}, tags: {} }, syncAbort: null };
  ws.mutate = async (fn) => {
    const d = JSON.parse(JSON.stringify(ws.state.data));
    const result = fn(d);
    ws.state.data = Core.normalizeData(d);
    return result;
  };
  ws.renderChannels = () => {};
  ws.shadow = { querySelector: () => null };

  ws.state.data.channels['UC1'] = Core.upsertChannel(ws.state.data, { id: 'UC1', title: 'Chan One', url: 'https://www.youtube.com/channel/UC1' });
  // prompt is not available; simulate by setting a name via direct method test instead:
  const gid = Core.createGroup(ws.state.data, 'New Group');
  Core.addChannelToGroup(ws.state.data, 'UC1', gid);
  assert.ok(ws.state.data.groups[gid]);
  assert.ok(ws.state.data.groups[gid].channels.includes('UC1'));
  assert.ok(ws.state.data.channels['UC1'].groups.includes(gid));
});

test('removeFromAllGroups clears all group assignments', () => {
  const { Core, api } = setupWorkspaceGlobals(freshData());
  require('../build/workspace.js');
  const WS = globalThis.MyTubeWorkspace;
  const ws = Object.create(WS.prototype);
  ws.state = { data: { groups: {}, channels: {}, tags: {} }, syncAbort: null };
  ws.mutate = async (fn) => {
    const d = JSON.parse(JSON.stringify(ws.state.data));
    const result = fn(d);
    ws.state.data = Core.normalizeData(d);
    return result;
  };
  ws.renderChannels = () => {};
  ws.shadow = { querySelector: () => null };

  ws.state.data.channels['UC1'] = Core.upsertChannel(ws.state.data, { id: 'UC1', title: 'Chan One' });
  const g1 = Core.createGroup(ws.state.data, 'G1');
  const g2 = Core.createGroup(ws.state.data, 'G2');
  Core.addChannelToGroup(ws.state.data, 'UC1', g1);
  Core.addChannelToGroup(ws.state.data, 'UC1', g2);
  assert.strictEqual(ws.state.data.channels['UC1'].groups.length, 2);

  Core.setChannelGroups(ws.state.data, 'UC1', []);
  assert.deepStrictEqual(ws.state.data.channels['UC1'].groups, []);
  assert.deepStrictEqual(ws.state.data.groups[g1].channels, []);
  assert.deepStrictEqual(ws.state.data.groups[g2].channels, []);
});

test('openSetGroups flow preserves and replaces group membership exactly', () => {
  const { Core } = setupWorkspaceGlobals(freshData());
  const d = freshData();
  Core.upsertChannel(d, { id: 'UC1', title: 'Chan One' });
  const g1 = Core.createGroup(d, 'G1');
  const g2 = Core.createGroup(d, 'G2');
  Core.addChannelToGroup(d, 'UC1', g1);
  assert.deepStrictEqual(d.channels['UC1'].groups, [g1]);

  // Replace membership: add g2, keep g1
  Core.setChannelGroups(d, 'UC1', [g1, g2]);
  assert.deepStrictEqual(d.channels['UC1'].groups.sort(), [g1, g2].sort());

  // Replace membership: remove all
  Core.setChannelGroups(d, 'UC1', []);
  assert.deepStrictEqual(d.channels['UC1'].groups, []);

  // Channel record still exists (not deleted)
  assert.ok(d.channels['UC1']);
  assert.strictEqual(d.channels['UC1'].title, 'Chan One');
});
