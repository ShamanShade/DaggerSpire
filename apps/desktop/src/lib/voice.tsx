/**
 * Optional voice/video for online campaigns: a small WebRTC mesh (fine for a table of up to ~6). The server
 * only relays the connection setup messages; audio and video go directly between players. STUN finds a
 * route through most home routers; very strict networks need a TURN server (Settings → Audio).
 */
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff, PhoneOff, Phone, Radio } from 'lucide-react';
import { useApp } from './app.tsx';
import { useCampaign } from './campaign.tsx';
import { Button, Select, Toggle, cx } from '../ui/kit.tsx';

type Peer = { pc: RTCPeerConnection; stream: MediaStream | null };

export function VoicePanel() {
  const c = useCampaign();
  const app = useApp();
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [video, setVideo] = useState(false);
  const [talking, setTalking] = useState(false);
  const [error, setError] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [, bump] = useState(0);
  const local = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, Peer>());
  const me = c.me.id;
  const ptt = app.settings.pushToTalk;
  const ice = (): RTCIceServer[] => {
    try {
      const custom = JSON.parse(localStorage.getItem('ds-ice') || 'null');
      if (Array.isArray(custom) && custom.length) return custom;
    } catch { /* default below */ }
    return [{ urls: 'stun:stun.l.google.com:19302' }];
  };
  const signal = (to: string, payload: unknown) => c.backend.sendRealtime({ type: 'rtc', campaignId: c.campaign.id, to, payload });

  const peerFor = (id: string) => {
    let p = peers.current.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ice() });
    p = { pc, stream: null };
    peers.current.set(id, p);
    local.current?.getTracks().forEach((t) => pc.addTrack(t, local.current!));
    pc.onicecandidate = (e) => e.candidate && signal(id, { candidate: e.candidate.toJSON() });
    pc.ontrack = (e) => {
      p!.stream = e.streams[0];
      bump((n) => n + 1);
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed'].includes(pc.connectionState)) drop(id);
      bump((n) => n + 1);
    };
    return p;
  };
  const drop = (id: string) => {
    peers.current.get(id)?.pc.close();
    peers.current.delete(id);
    bump((n) => n + 1);
  };

  // Room changes: whoever has the smaller id makes the offer, so two peers never both offer.
  useEffect(() => {
    if (!joined) return;
    const room = c.voice.room.filter((id) => id !== me);
    for (const id of [...peers.current.keys()]) if (!room.includes(id)) drop(id);
    for (const id of room) {
      if (peers.current.has(id) || me > id) continue;
      const p = peerFor(id);
      void p.pc.createOffer().then(async (o) => {
        await p.pc.setLocalDescription(o);
        signal(id, { sdp: p.pc.localDescription });
      });
    }
  }, [c.voice.room, joined]);

  useEffect(() => {
    const s = c.voice.signal;
    if (!joined || !s) return;
    const p = peerFor(s.from);
    void (async () => {
      try {
        if (s.payload.sdp) {
          await p.pc.setRemoteDescription(s.payload.sdp);
          if (s.payload.sdp.type === 'offer') {
            await p.pc.setLocalDescription(await p.pc.createAnswer());
            signal(s.from, { sdp: p.pc.localDescription });
          }
        } else if (s.payload.candidate) await p.pc.addIceCandidate(s.payload.candidate);
      } catch (e) {
        console.warn('rtc', e);
      }
    })();
  }, [c.voice.signal]);

  // Push-to-talk: the mic is live only while the key is held.
  useEffect(() => {
    if (!joined || !ptt) return;
    const set = (on: boolean) => {
      setTalking(on);
      local.current?.getAudioTracks().forEach((t) => (t.enabled = on && !muted));
    };
    set(false);
    const down = (e: KeyboardEvent) => e.code === app.settings.pttKey && !(e.target instanceof HTMLInputElement) && set(true);
    const up = (e: KeyboardEvent) => e.code === app.settings.pttKey && set(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => (window.removeEventListener('keydown', down), window.removeEventListener('keyup', up));
  }, [joined, ptt, muted, app.settings.pttKey]);

  useEffect(() => () => leave(), []);
  useEffect(() => {
    void navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {});
  }, [joined]);

  const join = async () => {
    setError('');
    try {
      local.current = await navigator.mediaDevices.getUserMedia({ audio: app.settings.micId ? { deviceId: app.settings.micId } : true, video });
      if (ptt) local.current.getAudioTracks().forEach((t) => (t.enabled = false));
      c.backend.sendRealtime({ type: 'voice', campaignId: c.campaign.id, join: true });
      setJoined(true);
    } catch (e) {
      setError(`Can't use your microphone${video ? ' or camera' : ''}: ${(e as Error).message}. Check your system's privacy settings.`);
    }
  };
  function leave() {
    c.backend.sendRealtime({ type: 'voice', campaignId: c.campaign.id, join: false });
    for (const id of [...peers.current.keys()]) drop(id);
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    setJoined(false);
  }
  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !m && (!ptt || talking)));
  };
  const toggleVideo = () => {
    const v = !video;
    setVideo(v);
    local.current?.getVideoTracks().forEach((t) => (t.enabled = v));
  };
  const others = c.voice.room.filter((id) => id !== me);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Voice and video go straight between players; the server only helps you find each other.</p>
      {!joined ? (
        <>
          <Toggle checked={video} onChange={setVideo} label="Join with camera" />
          <Select value={app.settings.micId} onChange={(e) => app.setSettings({ micId: e.target.value })}>
            <option value="">Default microphone</option>
            {devices.filter((d) => d.kind === 'audioinput').map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Microphone'}</option>)}
          </Select>
          <Button variant="primary" className="w-full" icon={<Phone className="size-4" />} onClick={() => void join()}>Join voice ({c.voice.room.length} in)</Button>
        </>
      ) : (
        <div className="flex gap-1">
          <Button className="flex-1" variant={muted ? 'danger' : 'subtle'} icon={muted ? <MicOff className="size-4" /> : <Mic className="size-4" />} onClick={toggleMute}>{muted ? 'Muted' : 'Mute'}</Button>
          <Button variant={video ? 'primary' : 'subtle'} icon={video ? <Video className="size-4" /> : <VideoOff className="size-4" />} onClick={toggleVideo} />
          <Button variant="danger" icon={<PhoneOff className="size-4" />} onClick={leave}>Leave</Button>
        </div>
      )}
      {joined && ptt && <div className={cx('flex items-center gap-2 rounded-lg px-3 py-2 text-xs', talking ? 'bg-ok/15 text-ok' : 'bg-panel2 text-muted')}><Radio className="size-3.5" />{talking ? 'Talking…' : `Hold ${app.settings.pttKey} to talk`}</div>}
      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="space-y-2">
        {joined && local.current && video && <VideoTile stream={local.current} name="You" muted />}
        {others.map((id) => {
          const p = peers.current.get(id);
          const name = c.voice.names[id] || c.members.find((m) => m.id === id)?.name || 'Player';
          return p?.stream ? <VideoTile key={id} stream={p.stream} name={name} /> : <div key={id} className="rounded-lg bg-panel2 px-3 py-2 text-sm">{name} <span className="text-xs text-muted">{joined ? 'connecting…' : 'in voice'}</span></div>;
        })}
      </div>
    </div>
  );
}

function VideoTile({ stream, name, muted }: { stream: MediaStream; name: string; muted?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const app = useApp();
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
      ref.current.volume = app.settings.volume;
    }
  }, [stream, app.settings.volume]);
  const hasVideo = stream.getVideoTracks().some((t) => t.enabled);
  return (
    <div className="relative overflow-hidden rounded-lg bg-black">
      <video ref={ref} autoPlay playsInline muted={muted} className={cx('w-full', !hasVideo && 'h-0')} />
      <div className={cx('px-2 py-1 text-xs', hasVideo ? 'absolute bottom-0 left-0 bg-black/60 text-white' : 'text-ink')}>{name}</div>
    </div>
  );
}
