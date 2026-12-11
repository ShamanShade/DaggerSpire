import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';

/**
 * Live connections. A client connects to /ws and sends {"type":"hello","token":"..."} first. It then
 * subscribes to campaigns it belongs to. Every outgoing campaign event is built per recipient (the caller
 * passes a function of userId), which is where GM-only redaction happens: nothing is broadcast raw.
 *
 * Voice/video: clients exchange WebRTC offers/answers/ICE through {"type":"rtc"} messages, relayed only
 * between members of the same campaign. Media flows peer to peer, never through this server.
 */
type Conn = { ws: WebSocket; userId: string; campaigns: Set<string>; alive: boolean; voice: Set<string> };
type Deps = {
  userFor: (token?: string) => { id: string; name: string } | undefined;
  canSubscribe: (campaignId: string, userId: string) => boolean;
  friendsOf: (userId: string) => string[];
  campaignsOf: (userId: string) => string[];
  onSeen: (userId: string) => void;
};

export function createRealtime(deps: Deps) {
  const conns = new Set<Conn>();
  const names = new Map<string, string>();
  const send = (c: Conn, msg: unknown) => {
    if (c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
  };
  const isOnline = (userId: string) => [...conns].some((c) => c.userId === userId);
  const onlineIn = (campaignId: string) => [...new Set([...conns].filter((c) => c.campaigns.has(campaignId)).map((c) => c.userId))];
  const voiceIn = (campaignId: string) => [...new Set([...conns].filter((c) => c.voice.has(campaignId)).map((c) => c.userId))];

  const toUser = (userId: string, msg: unknown) => {
    for (const c of conns) if (c.userId === userId) send(c, msg);
  };
  const toCampaign = (campaignId: string, make: (userId: string) => unknown) => {
    const cache = new Map<string, unknown>();
    for (const c of conns) {
      if (!c.campaigns.has(campaignId)) continue;
      if (!cache.has(c.userId)) cache.set(c.userId, make(c.userId));
      const msg = cache.get(c.userId);
      if (msg) send(c, msg);
    }
  };
  const presenceChanged = (userId: string) => {
    const online = isOnline(userId);
    const msg = { type: 'presence', userId, online };
    for (const f of deps.friendsOf(userId)) toUser(f, msg);
    for (const cid of deps.campaignsOf(userId)) toCampaign(cid, () => ({ ...msg, campaignId: cid, online: onlineIn(cid) }));
  };

  let wss: WebSocketServer | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const attach = (server: Server) => {
    wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
    wss.on('connection', (ws) => {
      const timer = setTimeout(() => ws.close(4001, 'auth timeout'), 10_000);
      let conn: Conn | null = null;
      ws.on('pong', () => conn && (conn.alive = true));
      ws.on('message', (raw) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return ws.close(4000, 'bad message');
        }
        if (!conn) {
          clearTimeout(timer);
          const u = msg.type === 'hello' ? deps.userFor(String(msg.token ?? '')) : undefined;
          if (!u) return ws.close(4003, 'forbidden');
          const wasOnline = isOnline(u.id);
          conn = { ws, userId: u.id, campaigns: new Set(), alive: true, voice: new Set() };
          names.set(u.id, u.name);
          conns.add(conn);
          deps.onSeen(u.id);
          send(conn, { type: 'ready', userId: u.id });
          if (!wasOnline) presenceChanged(u.id);
          return;
        }
        const c = conn;
        const cid = String(msg.campaignId ?? '');
        switch (msg.type) {
          case 'ping':
            return send(c, { type: 'pong', t: msg.t });
          case 'subscribe':
            if (!deps.canSubscribe(cid, c.userId)) return send(c, { type: 'error', error: 'Not a member of that campaign.' });
            c.campaigns.add(cid);
            send(c, { type: 'subscribed', campaignId: cid, online: onlineIn(cid), voice: voiceIn(cid) });
            return toCampaign(cid, () => ({ type: 'presence', campaignId: cid, userId: c.userId, online: onlineIn(cid) }));
          case 'unsubscribe':
            c.campaigns.delete(cid);
            c.voice.delete(cid);
            return toCampaign(cid, () => ({ type: 'presence', campaignId: cid, userId: c.userId, online: onlineIn(cid) }));
          case 'voice': {
            // Join or leave the campaign's voice/video room; peers then negotiate with 'rtc' messages.
            if (!c.campaigns.has(cid)) return;
            if (msg.join) c.voice.add(cid);
            else c.voice.delete(cid);
            return toCampaign(cid, () => ({ type: 'voice', campaignId: cid, userId: c.userId, joined: !!msg.join, room: voiceIn(cid), names: Object.fromEntries(voiceIn(cid).map((id) => [id, names.get(id) ?? ''])) }));
          }
          case 'rtc': {
            const to = String(msg.to ?? '');
            if (!c.voice.has(cid)) return;
            for (const t of conns) if (t.userId === to && t.voice.has(cid)) send(t, { type: 'rtc', campaignId: cid, from: c.userId, payload: msg.payload });
            return;
          }
          case 'typing':
            if (c.campaigns.has(cid)) toCampaign(cid, (uid) => (uid === c.userId ? null : { type: 'typing', campaignId: cid, userId: c.userId }));
            return;
        }
      });
      ws.on('close', () => {
        clearTimeout(timer);
        if (!conn) return;
        conns.delete(conn);
        for (const cid of conn.voice) toCampaign(cid, () => ({ type: 'voice', campaignId: cid, userId: conn!.userId, joined: false, room: voiceIn(cid) }));
        if (!isOnline(conn.userId)) presenceChanged(conn.userId);
      });
    });
    heartbeat = setInterval(() => {
      for (const c of conns) {
        if (!c.alive) {
          c.ws.terminate();
          continue;
        }
        c.alive = false;
        c.ws.ping();
      }
    }, 30_000);
    heartbeat.unref();
  };

  return {
    attach,
    toUser,
    toCampaign,
    toAll: (msg: unknown) => conns.forEach((c) => send(c, msg)),
    isOnline,
    onlineIn,
    onlineCount: () => new Set([...conns].map((c) => c.userId)).size,
    presenceChanged,
    unsubscribe: (userId: string, campaignId: string) => {
      for (const c of conns) if (c.userId === userId) {
        c.campaigns.delete(campaignId);
        c.voice.delete(campaignId);
        send(c, { type: 'removed', campaignId });
      }
    },
    /** After a role change: drop subscriptions the user may no longer hold. */
    refreshSubscriptions: (userId: string) => {
      for (const c of conns) if (c.userId === userId) for (const cid of [...c.campaigns]) if (!deps.canSubscribe(cid, userId)) c.campaigns.delete(cid);
    },
    close: () => {
      if (heartbeat) clearInterval(heartbeat);
      wss?.close();
      for (const c of conns) c.ws.terminate();
    },
  };
}
