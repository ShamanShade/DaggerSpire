import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createApp } from '../src/app.ts';

test('accounts, campaigns, sheets, rolls and live updates', async () => {
  const { server } = createApp(':memory:');
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: (await res.json()) as any };
  };

  let ws: WebSocket | undefined;
  try {
    const gm = (await api('POST', '/api/register', { email: 'gm@x.io', password: 'password1', name: 'GM' })).json.token;
    const pl = (await api('POST', '/api/register', { email: 'p@x.io', password: 'password2', name: 'Player' })).json.token;
    assert.equal((await api('POST', '/api/register', { email: 'gm@x.io', password: 'password1', name: 'GM' })).status, 409);
    assert.equal((await api('POST', '/api/login', { email: 'gm@x.io', password: 'wrong-pass' })).status, 401);
    assert.equal((await api('POST', '/api/login', { email: 'GM@x.io', password: 'password1' })).status, 200);
    assert.equal((await api('GET', '/api/campaigns')).status, 401);

    const camp = (await api('POST', '/api/campaigns', { name: 'Witherwild' }, gm)).json;
    assert.equal((await api('GET', `/api/campaigns/${camp.id}`, undefined, pl)).status, 404);
    assert.equal((await api('POST', '/api/campaigns/join', { code: camp.joinCode.toLowerCase() }, pl)).status, 200);

    // Player listens live.
    ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    const events: any[] = [];
    await new Promise<void>((resolve) => {
      ws!.on('open', () => ws!.send(JSON.stringify({ token: pl, campaignId: camp.id })));
      ws!.on('message', (m) => {
        const e = JSON.parse(String(m));
        events.push(e);
        if (e.type === 'ready') resolve();
      });
    });

    const sheet = (await api('POST', '/api/docs', { kind: 'character', campaignId: camp.id, data: { name: 'Lyra', hpMarked: 0 } }, pl)).json;
    assert.equal((await api('PUT', `/api/docs/${sheet.id}`, { data: { name: 'Lyra', hpMarked: 2 } }, gm)).status, 200, 'GM can mark damage');
    assert.equal((await api('DELETE', `/api/docs/${sheet.id}`, undefined, gm)).status, 403, 'GM cannot delete a player sheet');

    assert.equal((await api('PATCH', `/api/campaigns/${camp.id}`, { state: { fear: 3 } }, pl)).status, 403);
    await api('PATCH', `/api/campaigns/${camp.id}`, { state: { fear: 3, notes: '' }, secret: { plot: 'twist' } }, gm);

    const roll = (await api('POST', `/api/campaigns/${camp.id}/rolls`, { label: 'Presence', modifier: 2 }, pl)).json;
    // Action rolls with Fear give the GM a Fear; keep rolling until one lands with Fear.
    let before = (await api('GET', `/api/campaigns/${camp.id}`, undefined, gm)).json.campaign.state.fear ?? 0;
    for (let i = 0; i < 60; i++) {
      const r = (await api('POST', `/api/campaigns/${camp.id}/rolls`, { label: 'Act', action: true }, pl)).json;
      const now = (await api('GET', `/api/campaigns/${camp.id}`, undefined, gm)).json.campaign.state.fear ?? 0;
      assert.equal(now - before, r.roll.outcome === 'fear' ? 1 : 0);
      if (r.roll.outcome === 'fear') break;
      before = now;
    }
    assert.equal(roll.roll.kind, 'duality');
    assert.equal((await api('POST', `/api/campaigns/${camp.id}/rolls`, { expression: '9d9999' }, pl)).status, 400);

    const view = (await api('GET', `/api/campaigns/${camp.id}`, undefined, pl)).json;
    assert.equal(view.docs[0].data.hpMarked, 2);
    assert.equal(view.campaign.state.fear, 4, 'GM set 3, then an action roll with Fear added 1');
    assert.equal(view.campaign.secret, undefined, 'players never see GM secrets');

    assert.equal((await api('DELETE', `/api/campaigns/${camp.id}/rolls`, undefined, pl)).status, 403, 'players cannot clear rolls');
    assert.equal((await api('DELETE', `/api/campaigns/${camp.id}/rolls`, undefined, gm)).status, 200);
    assert.equal((await api('GET', `/api/campaigns/${camp.id}`, undefined, gm)).json.rolls.length, 0);
    assert.equal((await api('POST', '/api/ai', { prompt: 'hi' }, gm)).status, 501, 'no key configured: clear message');
    // With a key, the server calls Anthropic's Messages API (stubbed here) and returns the text.
    const realFetch = globalThis.fetch;
    let sent: any;
    globalThis.fetch = (async (url: any, init?: any) => {
      if (String(url).startsWith('https://api.anthropic.com/')) {
        sent = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
        return new Response(JSON.stringify({ content: [{ type: 'text', text: '## Captain Vex' }] }), { status: 200 });
      }
      return realFetch(url, init);
    }) as typeof fetch;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    try {
      const ai = await api('POST', '/api/ai', { prompt: 'Make an NPC' }, gm);
      assert.equal(ai.json.text, '## Captain Vex');
      assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
      assert.equal(sent.headers['x-api-key'], 'test-key');
      assert.equal(sent.body.messages[0].content, 'Make an NPC');
      // A Gemini key takes priority and uses Google's generateContent API.
      process.env.GEMINI_API_KEY = 'g-key';
      globalThis.fetch = (async (url: any, init?: any) => {
        if (!String(url).startsWith('https://generativelanguage.googleapis.com/')) return realFetch(url, init);
        sent = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: '## Mira' }] } }] }), { status: 200 });
      }) as typeof fetch;
      const g = await api('POST', '/api/ai', { prompt: 'Another NPC' }, gm);
      assert.equal(g.json.text, '## Mira');
      assert.match(sent.url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-[^:]+:generateContent$/);
      assert.equal(sent.headers['x-goog-api-key'], 'g-key');
      assert.equal(sent.body.contents[0].parts[0].text, 'Another NPC');
    } finally {
      delete process.env.ANTHROPIC_API_KEY;
      delete process.env.GEMINI_API_KEY;
      globalThis.fetch = realFetch;
    }

    await new Promise((r) => setTimeout(r, 50));
    const types = events.map((e) => e.type);
    assert.ok(types.includes('doc') && types.includes('campaign') && types.includes('roll') && types.includes('rollsCleared'), types.join());
    assert.equal(events.find((e) => e.type === 'campaign').campaign.secret, undefined);
    ws.close();
  } finally {
    ws?.terminate(); // a failed assertion must not leave the socket open and hang the run
    server.close();
  }
});
