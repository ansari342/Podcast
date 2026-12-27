'use client';
import Link from 'next/link';
import { Suspense, use, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { useDevices } from '@/hooks/useDevices';
import { useLeaveGuard } from '@/hooks/useLeaveGuard';
import { useIdentity, useLiveRoom, type Person } from '@/hooks/useLiveRoom';
import { useStore } from '@/lib/sync';
import { GAMES, isPlayable, type GameCategory, type GameId } from '@/lib/games';
import { GameBoard, Scoreboard, caption, hiddenForMe, mutedForMe, startGame, type GameRef } from '@/components/GameBoard';
import { SAMPLE_PLAN, nextAfter, type PlanItem } from '@/lib/plan';
import { topicFit } from '@/lib/analytics';
import { SOUNDS, playSound, preloadSounds, onSfx, sfxContext, type CustomSound } from '@/lib/sfx';
import { LocalRecorder, TrackRecorder } from '@/lib/recorder/LocalRecorder';
import { ActiveRecorder } from '@/lib/recorder/ActiveRecorder';
import { UploadQueue } from '@/lib/recorder/uploadQueue';
import { makeS3Send } from '@/lib/recorder/s3Send';
import { chunkStore } from '@/lib/recorder/chunkStore';
import { pickSticker, pickTarget, place, trackFace, type FaceBox, type Overlay } from '@/lib/overlay';
import { fixThis, testTone, SYMPTOMS, type FixStep, type Symptom } from '@/lib/fixThis';
import { runChecks, type Check } from '@/lib/checks';
import { StudioSetProcessor, isRoomSet } from '@/lib/studioSet';
import { hostColor } from '@/lib/hostColors';

type Tab = 'games' | 'topics' | 'setup' | null;
type Status = { up: number; done: number; freeGb: number | null; ns: string; cam: boolean; err?: string };
type Rec = { state: 'idle' | 'countdown' | 'rec' | 'paused'; at: number; by: string; pausedAt?: number; pausedTotal: number };
const SETS = [{ id: 'none', name: 'Off' }, { id: 'blur', name: 'Blur' }, { id: 'blush', name: 'Blush' }, { id: 'gallery', name: 'Gallery' }, { id: 'rose', name: 'Rosé' }, { id: 'studio', name: 'Studio' }, { id: 'brick', name: 'Loft' }, { id: 'city', name: 'Night city' }] as const;
const REACTIONS = ['😂', '🔥', '👏', '😮', '💀', '❤️'];
const GAME_CATS: { id: 'all' | GameCategory; label: string }[] = [
  { id: 'all', label: 'All games' },
  { id: 'gameshow', label: 'Game shows' },
  { id: 'party', label: 'Party & bluff' },
  { id: 'draft', label: 'Draft & rank' },
  { id: 'quick', label: 'Quick hits' },
];

export default function Page(props: { params: Promise<{ session: string }> }) {
  return <Suspense><Studio {...props} /></Suspense>;
}

/**
 * Studio (brief: Screens → 3). Everything shared — recording, games, plan, set, overlays — lives in the shared store,
 * so all browsers stay in step and anyone can press Record (S3).
 */
function Studio({ params }: { params: Promise<{ session: string }> }) {
  const { session } = use(params);
  const sp = useSearchParams();
  const d = useDevices();
  const { identity, name } = useIdentity();
  const live = useLiveRoom(session, identity, name, d.stream);
  const { store, people, emit, onEvent, companions } = live;
  useStore(store);
  const me = identity;
  const count = Math.max(1, people.length);
  const userId = `${name}-${identity}`;
  useEffect(() => { if (live.status === 'live' || live.status === 'not-configured') store.set(`uid.${identity}`, userId); }, [userId, live.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- shared state ----
  const rec = store.get<Rec>('rec') ?? { state: 'idle', at: 0, by: '', pausedTotal: 0 };
  const title = store.get<string>('title') ?? sp.get('title') ?? 'Episode';
  const plan = store.get<PlanItem[]>('plan') ?? SAMPLE_PLAN;
  const nowId = store.get<string>('now') ?? plan[0]?.id ?? null;
  const set = store.get<string>('set') ?? 'none';
  const screenOnRec = store.get<boolean>('screenRec') ?? true;
  const game = store.get<GameRef | null>('game') ?? null;
  const boardOn = (id: GameId) => store.get<boolean>(`board.${id}`) ?? GAMES.find((g) => g.id === id)!.boardOnRecording;
  const overlays = store.under<Overlay>('ov.');
  const customSound = store.get<CustomSound | null>('sfx.custom') ?? null;
  const debate = store.get<string | null>('debate') ?? null;
  const statuses = store.under<Status>('st.');
  const fixes = store.under<FixStep[]>('fix.');
  useEffect(() => { if (sp.get('title') && !store.get('title')) store.set('title', sp.get('title')); }, [sp, store]);

  // Test mode: name the episode "test" (or "test 2" for 2-player testing!) and pretend players fill empty seats.
  const titleLower = title.trim().toLowerCase();
  const testMode = titleLower === 'test' || titleLower === 'test 2' || titleLower === 'test2';
  const testSeats = titleLower === 'test 2' || titleLower === 'test2' ? 2 : 3;
  const [actAs, setActAs] = useState<string | null>(null);
  const gamePeople: Person[] = testMode
    ? [...people, ...Array.from({ length: Math.max(0, testSeats - people.length) }, (_, i) => ({
        identity: `test-${i + 1}`,
        name: ['Ahmad', 'Omar'][i] ?? `Tester ${people.length + i + 1}`,
        isLocal: false,
        joinedAt: Number.MAX_SAFE_INTEGER,
      }))]
    : people;
  const gameMe = testMode && actAs && gamePeople.some((p) => p.identity === actAs) ? actAs : me;
  const gameCount = Math.max(1, gamePeople.length);

  // ---- local UI ----
  const [tab, setTab] = useState<Tab>(null);
  const [gameCat, setGameCat] = useState<'all' | GameCategory>('all');
  const [layoutOverride, setLayoutOverride] = useState<'board' | 'spotlight' | null>(null);
  const [muted, setMuted] = useState(false);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [menu, setMenu] = useState<'react' | 'overlay' | 'sfx' | null>(null);
  const [prompt, setPrompt] = useState('');
  const [now, setNow] = useState(Date.now());
  const [floaters, setFloaters] = useState<{ id: number; emoji: string; x: number }[]>([]);
  const [faces, setFaces] = useState<Record<string, FaceBox | null>>({});
  const [fix, setFix] = useState<FixStep[] | null>(null);
  const [symptom, setSymptom] = useState<Symptom>('general');
  const [recError, setRecError] = useState('');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [sfxBusy, setSfxBusy] = useState('');
  const [agenda, setAgenda] = useState<{ subject: string; receivedAt: number; items: string[] } | null>(null);
  useEffect(() => { setLayoutOverride(null); }, [game?.id]);
  useEffect(() => { fetch(`/api/agenda?session=${session}`).then((r) => r.json()).then((j) => setAgenda(j.agenda)).catch(() => {}); }, [session]);
  const applyAgenda = () => { if (!agenda) return; const items = agenda.items.map((t, i) => ({ id: `a${agenda.receivedAt}-${i}`, title: t, done: false })); store.setMany({ plan: items, now: items[0]?.id ?? null }); };
  useEffect(() => { if (agenda?.items.length && Date.now() - agenda.receivedAt < 3 * 864e5 && store.get('plan') === undefined && live.status !== 'connecting') { const t = setTimeout(() => { if (store.get('plan') === undefined) applyAgenda(); }, 2500); return () => clearTimeout(t); } }, [agenda, live.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const [upl, setUpl] = useState({ done: 0, pending: 0 });
  const upRef = useRef(upl); upRef.current = upl;
  const [full, setFull] = useState(false);
  const [invite, setInvite] = useState('');
  useEffect(() => { fetch(`/api/invite?session=${session}`).then((r) => r.json()).then((j) => j.path && setInvite(location.origin + j.path)).catch(() => {}); }, [session]);
  useEffect(() => { const f = () => setFull(true); window.addEventListener('st3-storage-full', f); return () => window.removeEventListener('st3-storage-full', f); }, []);
  const els = useRef(new Map<string, HTMLVideoElement>());
  const screenEl = useRef<HTMLVideoElement | null>(null);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  useEffect(() => { d.stream?.getAudioTracks().forEach((t) => (t.enabled = !muted)); }, [muted, d.stream]);
  useEffect(() => { d.stream?.getVideoTracks().forEach((t) => (t.enabled = camOn)); }, [camOn, d.stream]);

  // ---- events: reactions, sound effects, face boxes ----
  useEffect(() => onEvent((e) => {
    if (e.type === 'react') { const id = Math.random(); setFloaters((f) => [...f, { id, emoji: String(e.emoji), x: 10 + Math.random() * 80 }]); setTimeout(() => setFloaters((f) => f.filter((x) => x.id !== id)), 2600); }
    if (e.type === 'sfx') void playSound(Number(e.i), store.get<CustomSound | null>('sfx.custom'));
    if (e.type === 'fix' && e.to === me) void runFixRef.current(String(e.symptom ?? 'general') as Symptom).then((steps) => store.set(`fix.${me}`, steps));
    if (e.type === 'face') setFaces((f) => ({ ...f, [e.from]: e.box as FaceBox | null }));
  }), [onEvent]);

  // ---- shared set (S12) ----
  const seat = Math.max(0, people.findIndex((p) => p.identity === me));
  const seats = Math.max(1, people.length);
  const roomSet = isRoomSet(set);
  const processor = useRef<{ kind: 'room' | 'blur'; p: StudioSetProcessor | import('@livekit/track-processors').BackgroundProcessorWrapper } | null>(null);
  const [processed, setProcessed] = useState<MediaStreamTrack | undefined>();
  const [setError, setSetError] = useState('');
  const processedFor = useRef<unknown>(null);
  const localSet = useRef<StudioSetProcessor | null>(null);
  useEffect(() => {
    if (live.cameraTrack()) return;
    const raw = d.stream?.getVideoTracks()[0];
    if (!raw || !roomSet) { if (localSet.current) { void localSet.current.destroy(); localSet.current = null; setProcessed(undefined); } return; }
    const layout = { set, seat, seats };
    if (localSet.current) { void localSet.current.update(layout); return; }
    const p = new StudioSetProcessor(layout); localSet.current = p;
    p.init({ kind: 'video' as never, track: raw }).then(() => setProcessed(p.processedTrack)).catch((e) => setSetError(`Set couldn’t start: ${(e as Error)?.message ?? e}`));
  }, [set, seat, seats, d.stream, live.status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { void localSet.current?.destroy(); }, []);
  useEffect(() => {
    const track = live.cameraTrack(); if (!track) return;
    if (processedFor.current !== track) { processor.current = null; processedFor.current = track; }
    let cancelled = false;
    (async () => {
      const cur = processor.current;
      if (set === 'none') { if (cur) { await track.stopProcessor(); processor.current = null; } setProcessed(undefined); return; }
      if (roomSet) {
        if (!StudioSetProcessor.supported()) { setSetError('This browser can’t run the shared set — try Chrome.'); return; }
        const layout = { set, seat, seats };
        if (cur?.kind === 'room') await (cur.p as StudioSetProcessor).update(layout);
        else { if (cur) await track.stopProcessor(); const p = new StudioSetProcessor(layout); processor.current = { kind: 'room', p }; await track.setProcessor(p); }
      } else {
        const tp = await import('@livekit/track-processors');
        if (!tp.supportsBackgroundProcessors()) return;
        const opts = { mode: 'background-blur' as const, blurRadius: 14 };
        if (cur?.kind === 'blur') await (cur.p as import('@livekit/track-processors').BackgroundProcessorWrapper).switchTo(opts);
        else { if (cur) await track.stopProcessor(); const p = tp.BackgroundProcessor(opts); processor.current = { kind: 'blur', p }; await track.setProcessor(p); }
      }
      if (!cancelled) { setSetError(''); setProcessed(processor.current?.p.processedTrack ?? track.mediaStreamTrack); }
    })().catch((e) => { if (!cancelled) setSetError(`Set couldn’t start: ${(e as Error)?.message ?? e}`); });
    return () => { cancelled = true; };
  }, [set, seat, seats, live.room, live.people.length, d.stream]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- overlays ----
  const myOverlay = overlays[me];
  useEffect(() => {
    if (!myOverlay || !d.stream) return;
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = new MediaStream(processed ? [processed] : d.stream.getVideoTracks()); void v.play();
    let stop: (() => void) | undefined; let last = 0;
    trackFace(v, (box) => { setFaces((f) => ({ ...f, [me]: box })); if (Date.now() - last > 120) { last = Date.now(); emit({ type: 'face', box }, true); } })
      .then((s) => (stop = s)).catch(() => {});
    return () => { stop?.(); v.srcObject = null; };
  }, [!!myOverlay, d.stream, me, processed]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- recording (R1–R6) ----
  const recorder = useRef<LocalRecorder | null>(null);
  const active = useRef<ActiveRecorder | null>(null);
  const uploader = useRef<UploadQueue | null>(null);
  const localSess = useRef('');
  const peopleRef = useRef(people); peopleRef.current = people;
  const sceneRef = useRef<() => import('@/lib/recorder/ActiveRecorder').Scene>(() => ({ tiles: [] }));
  sceneRef.current = () => {
    const shown = people.find((p) => p.screen);
    const g = store.get<GameRef | null>('game');
    return {
      tiles: people.map((p) => ({ el: els.current.get(p.identity) ?? null, mirrored: p.isLocal && !roomSet, overlay: overlays[p.identity], face: faces[p.identity] ?? undefined })),
      seamless: roomSet,
      screen: shown && screenOnRec ? screenEl.current : null,
      board: g && boardOn(g.id) ? caption(store, gamePeople) : null,
      caption: store.get<string | null>('debate') ?? null,
    };
  };

  useEffect(() => {
    const running = !!recorder.current;
    if ((rec.state === 'countdown' && now >= rec.at) || rec.state === 'rec' || rec.state === 'paused') {
      if (!running && d.stream) {
        const part = Date.now().toString(36);
        localSess.current = `${session}~${part}`;
        uploader.current = new UploadQueue(localSess.current, makeS3Send(userId), (done, pending) => setUpl({ done, pending }));
        const r = new LocalRecorder(localSess.current, userId, rec.at, { onChunk: (m) => uploader.current?.add(m) });
        recorder.current = r; setRecError('');
        void r.start(d.stream, d.rawMic).then(() => { if (store.get<Rec>('rec')?.state === 'paused') r.pause(); })
          .catch((err) => { setRecError(`Recording couldn’t start on this computer: ${(err as Error)?.message ?? err}`); recorder.current = null; });
      }
      const owner = peopleRef.current.some((p) => p.identity === rec.by) ? rec.by : peopleRef.current[0]?.identity;
      if (owner === me && !active.current && recorder.current && d.stream) {
        const a = new ActiveRecorder(localSess.current, rec.at, () => sceneRef.current(), (m) => uploader.current?.add(m));
        a.setAudio(peopleRef.current.flatMap((p) => (p.isLocal ? d.stream!.getAudioTracks() : p.audio ? [p.audio] : [])));
        try { a.start(); active.current = a; } catch (err) { setRecError(`Episode video couldn’t start: ${(err as Error).message}`); }
        void fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: session, title, startedAt: rec.at, people: Object.fromEntries(peopleRef.current.map((p) => [p.identity, p.name])) }) }).catch(() => {});
      }
      if (rec.state === 'countdown' && recorder.current) store.set('rec', { ...rec, state: 'rec' });
      if (rec.state === 'paused') { recorder.current?.pause(); active.current?.pause(); screenRec.current?.pause(); }
      if (rec.state === 'rec') { recorder.current?.resume(); active.current?.resume(); screenRec.current?.resume(); }
    }
    if (rec.state === 'idle' && running) {
      const r = recorder.current!, a = active.current, sr = screenRec.current; recorder.current = null; active.current = null; screenRec.current = null;
      void (async () => {
        await Promise.allSettled([r.stop(), a?.stop(), sr?.stop()]);
        if (a) void fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: session, title, startedAt: rec.at, durationMs: Date.now() - rec.at - rec.pausedTotal, people: Object.fromEntries(peopleRef.current.map((p) => [p.identity, p.name])), markers: markerList(), events: eventList() }) }).catch(() => {});
      })();
    }
  }, [rec.state, rec.at, rec.by, now >= rec.at, d.stream, people.map((p) => p.identity).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { d.lock(rec.state !== 'idle'); }, [rec.state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onSfx((b) => active.current?.mixBuffer(b)), []);
  useEffect(() => { preloadSounds(customSound); }, [customSound?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const screenRec = useRef<TrackRecorder | null>(null);
  const myScreen = people.find((p) => p.isLocal)?.screen;
  useEffect(() => {
    const want = !!myScreen && screenOnRec && !!recorder.current && (rec.state === 'rec' || rec.state === 'paused');
    if (want && !screenRec.current) { const t = new TrackRecorder(localSess.current, rec.at, 'screen', (m) => uploader.current?.add(m)); t.start(new MediaStream([myScreen!])); screenRec.current = t; }
    if (!want && screenRec.current) { const t = screenRec.current; screenRec.current = null; void t.stop(); }
  }, [myScreen, screenOnRec, rec.state, now >= rec.at]); // eslint-disable-line react-hooks/exhaustive-deps

  const elapsedNow = () => Date.now() - rec.at - rec.pausedTotal;
  const recording = rec.state === 'rec' || rec.state === 'paused';
  const logEvent = (type: string, label: string) => { if (recording) store.set(`ev.${Date.now()}.${me}`, { t: elapsedNow(), type, label, by: name }); };
  const addMarker = () => { if (recording) store.set(`mk.${Date.now()}.${me}`, { t: elapsedNow(), by: name }); };
  const markerList = () => Object.values(store.under<{ t: number; by: string }>('mk.')).filter((m) => m.t >= 0).sort((a, b) => a.t - b.t);
  const eventList = () => Object.values(store.under<{ t: number; type: string; label: string; by: string }>('ev.')).filter((m) => m.t >= 0).sort((a, b) => a.t - b.t);
  const markers = markerList().filter((m) => m.t <= elapsedNow());
  const lastGame = useRef(0);
  useEffect(() => { if (game && game.round !== lastGame.current) { lastGame.current = game.round; logEvent('game', GAMES.find((g) => g.id === game.id)?.name ?? game.id); } }, [game?.round]); // eslint-disable-line react-hooks/exhaustive-deps

  const playSfx = (i: number) => { emit({ type: 'sfx', i }); logEvent('sound', i < SOUNDS.length ? SOUNDS[i].name : customSound?.name ?? 'Upload'); };
  const uploadSound = async (f: File) => {
    setSfxBusy('Uploading…');
    try {
      const r = await fetch('/api/sfx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: session, type: f.type || 'audio/mpeg', bytes: f.size }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error);
      const put = await fetch(j.url, { method: 'PUT', body: f, headers: { 'content-type': f.type || 'audio/mpeg' } }); if (!put.ok) throw new Error('Upload failed');
      store.set('sfx.custom', { name: f.name.replace(/\.[^.]+$/, '').slice(0, 20), key: j.key }); setSfxBusy('');
    } catch (e) { setSfxBusy((e as Error).message || 'Upload failed'); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement; if (el.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[1-9]$/.test(e.key)) { const i = Number(e.key) - 1; if (i < SOUNDS.length || customSound) playSfx(i); }
      if (e.key === 'm' || e.key === 'M') addMarker();
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    let last = '';
    const tick = async () => {
      const est = await navigator.storage?.estimate?.().catch(() => undefined);
      const st: Status = { up: upRef.current.pending, done: upRef.current.done, freeGb: est?.quota && est.usage !== undefined ? Math.round((est.quota - est.usage) / 1e8) / 10 : null, ns: d.noise, cam: !!d.stream?.getVideoTracks()[0], err: d.error ?? undefined };
      const j = JSON.stringify(st); if (j !== last) { last = j; store.set(`st.${me}`, st); }
    };
    void tick(); const t = setInterval(tick, 3000); return () => clearInterval(t);
  }, [d.noise, d.stream, d.error, me, store]);

  useEffect(() => { active.current?.setAudio(people.flatMap((p) => (p.isLocal ? d.stream?.getAudioTracks() ?? [] : p.audio ? [p.audio] : []))); }, [people, d.stream]);

  useEffect(() => {
    void chunkStore.sessions().then((ids) => ids.forEach(async (id) => {
      if (id === localSess.current) return;
      const m = await chunkStore.manifest(id);
      if (!m) return;
      if (!m.chunks.length && m.stoppedAt) { await chunkStore.deleteSession(id); return; }
      void new UploadQueue(id, makeS3Send(m.userId)).resumeFromDisk();
    }));
  }, []);

  useLeaveGuard(rec.state !== 'idle' || upl.pending > 0);

  const stopLocal = async () => {
    const r = recorder.current, a = active.current, sr = screenRec.current; recorder.current = null; active.current = null; screenRec.current = null;
    await Promise.allSettled([r?.stop(), a?.stop(), sr?.stop()]);
  };
  useEffect(() => () => { void stopLocal(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = async () => {
    if ((recording || upl.pending > 0) && !confirmLeave) { setConfirmLeave(true); return; }
    await stopLocal(); location.href = '/';
  };

  useEffect(() => {
    const unlock = () => { void live.startAudio().catch(() => {}); document.querySelectorAll('audio').forEach((a) => void a.play().catch(() => {})); void sfxContext().resume().catch(() => {}); };
    window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, [live.startAudio]); // eslint-disable-line react-hooks/exhaustive-deps

  const startRecording = () => store.set('rec', { state: 'countdown', at: Date.now() + 3000, by: me, pausedTotal: 0 });
  const pause = () => store.set('rec', { ...rec, state: 'paused', pausedAt: Date.now() });
  const resume = () => store.set('rec', { ...rec, state: 'rec', pausedTotal: rec.pausedTotal + (Date.now() - (rec.pausedAt ?? Date.now())), pausedAt: undefined });
  const stop = () => { store.set('rec', { state: 'idle', at: rec.at, by: rec.by, pausedTotal: rec.pausedTotal }); setConfirmStop(false); };
  const elapsed = rec.state === 'paused' ? (rec.pausedAt ?? now) - rec.at - rec.pausedTotal : now - rec.at - rec.pausedTotal;
  const fmt = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const p = (n: number) => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };

  // ---- media routing for games (G3, G21, G27, G29) ----
  const mutedIds = mutedForMe(store, gameMe);
  const hiddenIds = hiddenForMe(store, gameMe);

  const toggleShare = async () => {
    try { const ok = await live.setScreenShare(!sharing); if (ok) setSharing(!sharing); } catch { setSharing(false); }
  };
  const screenPerson = people.find((p) => p.screen);
  const showGame = !!game;
  const activeGameMeta = game ? GAMES.find((g) => g.id === game.id) : null;
  const gameLayout: 'board' | 'spotlight' = layoutOverride ?? activeGameMeta?.layout ?? 'board';
  const fullView = tab === 'games' || tab === 'topics';
  const setPlan = (p: PlanItem[]) => store.set('plan', p);
  const next = nextAfter(plan, nowId);
  const move = (i: number, dir: -1 | 1) => { const j = i + dir; if (j < 0 || j >= plan.length) return; const c = [...plan]; [c[i], c[j]] = [c[j], c[i]]; setPlan(c); };
  const addOverlay = (e: React.FormEvent) => { e.preventDefault(); if (!prompt.trim()) return; store.set(`ov.${pickTarget(prompt, people, me)}`, pickSticker(prompt)); setPrompt(''); setMenu(null); };
  const fixFor = (sym: Symptom) => fixThis(sym, { stream: d.stream, error: d.error, retry: d.retry, recording, muted, unmute: () => setMuted(false), callStatus: live.status, startAudio: live.startAudio,
    setEchoCancel: d.setEchoCancel, setHd: d.setHd, speakerId: d.speakerId, reconnect: () => { if (!recording) location.reload(); } });
  const runFixRef = useRef(fixFor); runFixRef.current = fixFor;
  const [checks, setChecks] = useState<Check[]>([]);
  useEffect(() => { if (tab !== 'setup') return; void runChecks().then(setChecks); const t = setInterval(() => void runChecks().then(setChecks), 30_000); return () => clearInterval(t); }, [tab]);
  const runFix = async () => { setFix([{ label: 'Checking…', ok: true }]); setFix(await fixFor(symptom)); setChecks(await runChecks()); };

  const tile = (p: Person, style: React.CSSProperties, showNameBadge = true) => (
    <PersonTile key={p.identity} p={p} style={style} mirror={p.isLocal && !roomSet} localTrack={p.isLocal ? (processed ?? d.stream?.getVideoTracks()[0]) : undefined}
      hidden={hiddenIds.includes(p.identity)} mutedAudio={mutedIds.includes(p.identity)} sinkId={d.speakerId} showNameBadge={showNameBadge}
      overlay={overlays[p.identity]} face={faces[p.identity] ?? undefined} pip={companions.find((c) => c.of === p.identity && c.video)?.video}
      register={(el) => { if (el) els.current.set(p.identity, el); else els.current.delete(p.identity); }} />
  );

  const TestModeBar = showGame && testMode && (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', padding: '5px 10px', borderRadius: 10, border: '1px dashed rgba(251,191,36,.45)', background: 'rgba(251,191,36,.06)', fontSize: 12, marginBottom: 10 }}>
      <span style={{ color: 'var(--warn)', fontWeight: 700 }}>Test ({testSeats}P) · View as</span>
      {gamePeople.map((p) => (
        <button key={p.identity} className="gb-chip-btn" aria-pressed={gameMe === p.identity} onClick={() => setActAs(p.identity)}
          style={{ minHeight: 26, background: gameMe === p.identity ? 'var(--warn)' : undefined, color: gameMe === p.identity ? '#0B0C10' : undefined }}>
          <span className="host-dot" style={{ background: gameMe === p.identity ? '#0B0C10' : hostColor(p.name, p.identity) }} />
          {p.isLocal ? 'You' : p.name}
        </button>
      ))}
    </div>
  );

  const GameNode = showGame && (
    <GameBoard
      store={store}
      me={gameMe}
      people={gamePeople.map((p) => ({ ...p, isLocal: p.identity === gameMe }))}
      isHost={gamePeople[0]?.identity === gameMe}
      layout={gameLayout}
      onToggleLayout={() => setLayoutOverride(gameLayout === 'spotlight' ? 'board' : 'spotlight')}
    />
  );

  const Controls = (
    <div className="dock">
      <div className="dock-group">
        <button className="icon-btn danger" aria-pressed={muted} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted(!muted)}><Icon name="mic" slash={muted} /></button>
        <button className="icon-btn danger" aria-pressed={!camOn} aria-label={camOn ? 'Turn camera off' : 'Turn camera on'} title="Camera" onClick={() => setCamOn(!camOn)}><Icon name="cam" slash={!camOn} /></button>
        <button className="icon-btn active" aria-pressed={sharing} aria-label={sharing ? 'Stop sharing' : 'Share screen'} title={sharing ? 'Stop sharing' : 'Share screen'} onClick={toggleShare} disabled={live.status !== 'live'}><Icon name="share" /></button>
        <button className="icon-btn" aria-pressed={menu === 'react'} aria-label="React" title="Reactions" onClick={() => setMenu(menu === 'react' ? null : 'react')}><Icon name="react" /></button>
        <button className="icon-btn" aria-pressed={menu === 'sfx'} aria-label="Sound effects" title="Soundboard (keys 1–9)" onClick={() => setMenu(menu === 'sfx' ? null : 'sfx')}><Icon name="sfx" /></button>
        <button className="icon-btn" aria-pressed={menu === 'overlay'} aria-label="Overlay" title="Face overlay" onClick={() => setMenu(menu === 'overlay' ? null : 'overlay')}><Icon name="overlay" /></button>
        {menu === 'react' && (
          <div className="popover" style={{ left: 0, padding: 8, display: 'flex', gap: 4 }}>
            {REACTIONS.map((r) => <button key={r} className="btn btn-ghost" style={{ fontSize: 26, minHeight: 46, padding: '0 10px' }} onClick={() => { emit({ type: 'react', emoji: r }); setMenu(null); }}>{r}</button>)}
          </div>)}
        {menu === 'sfx' && (
          <div className="popover" style={{ left: 0, width: 320, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="section-title">Soundboard</span>
              <span className="muted" style={{ fontSize: 11 }}>Keys 1–9</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              {SOUNDS.map((snd, i) => (
                <button key={snd.id} className="btn btn-wrap" style={{ minHeight: 54, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', padding: 8, gap: 2 }} onClick={() => playSfx(i)}>
                  <span style={{ color: 'var(--accent-text)', fontWeight: 800, fontSize: 11 }}>{i + 1}</span>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{snd.name}</span>
                </button>
              ))}
              {customSound && (
                <button className="btn btn-wrap" style={{ minHeight: 54, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', padding: 8, gap: 2 }} onClick={() => playSfx(8)}>
                  <span style={{ color: 'var(--accent-text)', fontWeight: 800, fontSize: 11 }}>9</span>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{customSound.name}</span>
                </button>
              )}
            </div>
          </div>)}
        {menu === 'overlay' && (
          <form onSubmit={addOverlay} className="popover" style={{ left: 0, width: 340, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="section-title">Face Overlay</span>
            <input className="input" autoFocus placeholder={`e.g. Crown on ${people.find((p) => !p.isLocal)?.name ?? 'my'} head`} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <button className="btn btn-primary">Add overlay</button>
            {Object.entries(overlays).map(([id, o]) => (
              <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                <span style={{ fontSize: 22 }}>{o.emoji}</span><span style={{ flex: 1 }} className="muted">{people.find((p) => p.identity === id)?.name ?? ''}</span>
                <button type="button" className="btn" style={{ minHeight: 30, fontSize: 12 }} onClick={() => store.set(`ov.${id}`, null)}>Remove</button>
              </div>))}
          </form>)}
      </div>

      <div className="dock-group">
        {rec.state === 'idle' && <button className="btn btn-rec" style={{ minHeight: 46, padding: '0 24px', fontSize: 15 }} onClick={startRecording} disabled={!d.stream}><span className="dot" style={{ background: '#fff' }} />Record</button>}
        {rec.state === 'countdown' && <span style={{ fontWeight: 700, padding: '0 14px', color: 'var(--warn)' }}>Starting…</span>}
        {(rec.state === 'rec' || rec.state === 'paused') && (<>
          <span style={{ fontFamily: 'var(--font-head)', fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: rec.state === 'rec' ? 'var(--rec)' : 'var(--muted)', padding: '0 6px', display: 'inline-flex', alignItems: 'center', gap: 8 }}><span className={rec.state === 'rec' ? 'dot dot-live' : 'dot'} />{fmt(elapsed)}</span>
          <button className="btn" style={{ minHeight: 40 }} title="Drop a marker (M)" onClick={addMarker}>Mark{markers.length ? ` · ${markers.length}` : ''}</button>
          <button className="btn" style={{ minHeight: 40, borderRadius: 999 }} onClick={rec.state === 'paused' ? resume : pause}>{rec.state === 'paused' ? 'Resume' : 'Pause'}</button>
          <button className="btn btn-rec" style={{ minHeight: 40 }} onClick={() => setConfirmStop(true)}>Stop</button>
        </>)}
        {confirmStop && (
          <div role="alertdialog" aria-label="Stop recording for everyone?" className="popover" style={{ left: '50%', transform: 'translateX(-50%)', width: 300, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <strong>Stop recording for everyone?</strong>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-rec" style={{ flex: 1, borderRadius: 10 }} onClick={stop}>Stop</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => setConfirmStop(false)}>Keep going</button>
            </div>
          </div>)}
      </div>

      <div className="dock-group">
        <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={leave}><Icon name="leave" size={18} />Leave</button>
        {confirmLeave && (
          <div role="alertdialog" aria-label="Leave the studio?" className="popover" style={{ right: 0, width: 300, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <strong>{recording ? 'Leave while recording?' : 'Leave before uploads finish?'}</strong>
            <span className="muted" style={{ fontSize: 13 }}>{recording ? 'Your recording stops here; everyone else keeps recording. ' : ''}Unfinished uploads resume next time you open the studio.</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-rec" style={{ flex: 1, borderRadius: 10 }} onClick={leave}>Leave</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => setConfirmLeave(false)}>Stay</button>
            </div>
          </div>)}
      </div>
    </div>
  );

  const countdownLeft = rec.state === 'countdown' ? Math.max(1, Math.ceil((rec.at - now) / 1000)) : 0;
  const filteredGames = GAMES.filter((g) => gameCat === 'all' || g.category === gameCat);

  return (
    <div className="studio">
      <header className="studio-top">
        <Link href="/" className="brand" aria-label="Home"><span className="brand-mark">3</span></Link>
        <TitleField value={title} onChange={(t) => store.set('title', t)} />
        {recording && <span className="chip chip-rec"><span className={rec.state === 'rec' ? 'dot dot-live' : 'dot'} />{rec.state === 'paused' ? 'Paused' : 'REC'}{upl.pending > 6 ? ` · uploading ${upl.pending}` : ''}</span>}
        {testMode && <span className="chip chip-test" title="Name episode “test” (3P) or “test 2” (2P) to try multiplayer games solo">Test {testSeats}P</span>}
        {rec.state === 'idle' && upl.pending > 0 && <span className="chip chip-warn">Uploading {upl.pending} — keep tab open</span>}
        {recError && <span className="chip chip-warn" style={{ color: 'var(--rec)' }}>{recError}</span>}
        {setError && <span className="chip chip-warn">{setError}</span>}
        {full && <span className="chip chip-warn">Storage full — delete old episodes in Library</span>}
        {live.status === 'connecting' && <span className="chip">Connecting…</span>}
        <span style={{ flex: 1 }} />
        <div className="avatars" title={people.map((p) => p.name).join(', ')}>
          {people.map((p) => <span key={p.identity} className="avatar" style={{ background: hostColor(p.name, p.identity) }}>{(p.name || '?')[0].toUpperCase()}</span>)}
        </div>
        <nav aria-label="Studio panels" className="seg">
          {(['games', 'topics', 'setup'] as const).map((t) => (
            <button key={t} className="btn" aria-pressed={tab === t} onClick={() => setTab(tab === t ? null : t)}>
              <Icon name={t} size={17} />{t[0].toUpperCase() + t.slice(1)}
            </button>))}
        </nav>
      </header>

      <div className="studio-body">
        <main className="studio-main" style={{ display: fullView ? 'none' : 'flex' }}>
          <div className={`stage${showGame || screenPerson ? ' frameless' : ''}`}>
            {showGame || screenPerson ? (
              showGame && !screenPerson && gameLayout === 'spotlight' ? (
                <div className="stage-spotlight">
                  <div className="stage-spotlight-cams">
                    <div className={`stage-grid${roomSet ? '' : ' gapped'}`} style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
                      {people.map((p) => tile(p, { width: '100%', height: '100%' }))}
                    </div>
                  </div>
                  <div className="side stage-spotlight-board">
                    {TestModeBar}
                    {GameNode}
                  </div>
                </div>
              ) : (
                <div className="stage-board-split">
                  <div className="side stage-board-main" style={{ padding: screenPerson && !showGame ? 0 : undefined, justifyContent: screenPerson && !showGame ? 'center' : 'flex-start' }}>
                    {screenPerson && !showGame && <ScreenView track={screenPerson.screen!} register={(el) => (screenEl.current = el)} />}
                    {TestModeBar}
                    {GameNode}
                    {screenPerson && showGame && <div style={{ display: 'none' }}><ScreenView track={screenPerson.screen!} register={(el) => (screenEl.current = el)} /></div>}
                    {screenPerson && (
                      <label className="chip" style={{ position: 'absolute', top: 10, right: 12, fontSize: 12, gap: 6 }}>
                        <input type="checkbox" checked={screenOnRec} onChange={(e) => store.set('screenRec', e.target.checked)} />Show screen in recording
                      </label>)}
                  </div>
                  <div className="stage-board-strip">
                    {people.map((p) => tile(p, { flex: 1, minHeight: 0, borderRadius: 14 }))}
                  </div>
                </div>
              )
            ) : (
              <div className={`stage-grid${roomSet ? '' : ' gapped'}`} style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
                {people.map((p) => tile(p, { width: '100%', height: '100%' }))}
              </div>
            )}
            {countdownLeft > 0 && <div style={{ position: 'absolute', inset: 0, background: 'rgba(11,12,16,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-head)', fontSize: 140, fontWeight: 800, zIndex: 10 }}>{countdownLeft}</div>}
            {debate && (
              <div style={{ position: 'absolute', left: '50%', bottom: 14, transform: 'translateX(-50%)', maxWidth: '88%', padding: '10px 28px 10px 18px', borderRadius: 14, background: 'rgba(11,12,16,.88)', backdropFilter: 'blur(10px)', textAlign: 'center', border: '1px solid var(--line-strong)', zIndex: 9 }}>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1.1, color: 'var(--accent-text)' }}>TONIGHT’S DEBATE</div>
                <div style={{ fontWeight: 600, fontSize: 16 }}>{debate}</div>
                <button className="btn btn-ghost" aria-label="Hide debate caption" style={{ position: 'absolute', top: 4, right: 4, minHeight: 24, padding: 4 }} onClick={() => store.set('debate', null)}><Icon name="close" size={12} /></button>
              </div>)}
            {floaters.map((f) => <span key={f.id} className="floater" style={{ left: `${f.x}%` }}>{f.emoji}</span>)}
          </div>
        </main>

        {tab && (
          <aside className="side side-scroll" aria-label={tab} style={{ flex: fullView ? '1 1 0' : '0 0 min(380px, 44vw)', padding: fullView ? '20px 24px' : 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 22 }}>{tab[0].toUpperCase() + tab.slice(1)}</h2>
              {tab === 'games' && <Scoreboard store={store} people={gamePeople} />}
              <button className="btn btn-ghost" aria-label="Close panel" style={{ minHeight: 34, padding: '0 8px' }} onClick={() => setTab(null)}><Icon name="close" size={17} /></button>
            </div>

            {tab === 'games' && (<>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {GAME_CATS.map((c) => (
                  <button key={c.id} className="gb-chip-btn" aria-pressed={gameCat === c.id} onClick={() => setGameCat(c.id)}>{c.label}</button>
                ))}
                <span style={{ flex: 1 }} />
                {!testMode && <span className="muted" style={{ fontSize: 12 }}>Tip: rename episode to “test” or “test 2” to try solo</span>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(275px, 1fr))', gap: 10 }}>
                {filteredGames.map((g) => {
                  const ok = isPlayable(g, gameCount); const on = boardOn(g.id);
                  return (
                    <div key={g.id} className={`game-card${ok ? '' : ' off'}`}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 15, fontFamily: 'var(--font-head)', color: ok ? 'var(--text)' : '#717580' }}>{g.name}</div>
                          <div className="muted" style={{ fontSize: 12, marginTop: 3, lineHeight: 1.35 }}>{g.line}</div>
                        </div>
                        {ok ? (
                          <button className="btn btn-primary" style={{ minHeight: 34, padding: '0 14px', fontSize: 13 }} onClick={() => { startGame(store, g.id, gamePeople, { host: gameMe }); setTab(null); }}>
                            {game?.id === g.id ? 'Restart' : 'Play'}
                          </button>
                        ) : <span className="pill">{g.min}+ players</span>}
                      </div>
                      {ok && (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 'auto' }}>
                          <span className="pill">{g.layout === 'spotlight' ? 'Camera spotlight' : 'Board view'}</span>
                          <span style={{ flex: 1 }} />
                          <button className="btn btn-ghost" title={on ? 'Recording shows the game board — click for faces only' : 'Recording shows faces only — click to show the board'}
                            style={{ minHeight: 26, padding: '0 8px', fontSize: 11 }} onClick={() => store.set(`board.${g.id}`, !on)}>
                            {on ? '▣ Board on rec' : '☺ Faces only'}
                          </button>
                        </div>
                      )}
                    </div>);
                })}
              </div>
            </>)}

            {tab === 'topics' && <Topics session={session} store={store} me={me} onAdd={(t) => setPlan([...plan, { id: `t${Date.now()}`, title: t, done: false }])} onShow={(t) => { store.set('debate', t); logEvent('debate', t); setTab(null); }} />}

            {tab === 'setup' && (<>
              <h3 className="section-title">People</h3>
              <span className="muted" style={{ fontSize: 13 }}>{count} {count === 1 ? 'person' : 'people'} in the room{live.status === 'not-configured' ? ' · local mode' : ''}</span>
              {people.map((p) => { const st = statuses[p.identity]; const warn = st && (st.err || (st.freeGb !== null && st.freeGb < 5) || st.up > 10 || p.quality === 'poor' || p.quality === 'lost'); return (
                <div key={p.identity} style={{ padding: 10, borderRadius: 12, background: 'var(--panel-2)', border: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="host-dot" style={{ background: warn ? 'var(--warn)' : hostColor(p.name, p.identity) }} />
                    <strong style={{ flex: 1 }}>{p.isLocal ? `${p.name} (you)` : p.name}</strong>
                    {!p.isLocal && <button className="btn" style={{ minHeight: 28, fontSize: 12, padding: '0 10px' }} onClick={() => { store.set(`fix.${p.identity}`, null); emit({ type: 'fix', to: p.identity, symptom: 'general' }); }}>Fix</button>}
                  </div>
                  {st ? <span className="muted" style={{ fontSize: 12 }}>{[p.quality && !['unknown', ''].includes(p.quality) ? `${p.quality[0].toUpperCase()}${p.quality.slice(1)} signal` : null, st.up ? `Uploading ${st.up}` : st.done ? 'All uploaded' : null, st.freeGb !== null ? `${st.freeGb} GB free` : null, `Noise ${st.ns}`, st.err].filter(Boolean).join(' · ')}</span> : <span className="muted" style={{ fontSize: 12 }}>Connecting…</span>}
                  {fixes[p.identity] && !p.isLocal && <span style={{ fontSize: 12, color: fixes[p.identity].every((f) => f.ok) ? 'var(--good)' : 'var(--warn)' }}>{fixes[p.identity].map((f) => f.note ? `${f.label}: ${f.note}` : `${f.label} ok`).join(' · ')}</span>}
                </div>); })}
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" readOnly value={invite} aria-label="Invite link" style={{ flex: 1, minWidth: 0, minHeight: 40, fontSize: 13 }} />
                <button className="btn btn-primary" style={{ minHeight: 40 }} disabled={!invite} onClick={() => navigator.clipboard.writeText(invite)}>Copy</button>
              </div>

              <h3 className="section-title" style={{ borderTop: '1px solid var(--line)', paddingTop: 16, marginTop: 4 }}>Plan</h3>
              {agenda && <div className="muted" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1 }}>Agenda from {new Date(agenda.receivedAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {agenda.items.length} items</span>
                <button className="btn" style={{ minHeight: 28, fontSize: 12 }} onClick={applyAgenda}>Use it</button>
              </div>}
              <div style={{ fontSize: 13 }}><span style={{ color: 'var(--accent-text)', fontWeight: 700 }}>Now</span> {plan.find((p) => p.id === nowId)?.title ?? '—'} <span className="muted">· Next: {next?.title ?? 'All done'}</span></div>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {plan.map((p, i) => (
                  <li key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 0', borderTop: '1px solid var(--line)' }}>
                    <input type="checkbox" aria-label="Done" checked={p.done} onChange={() => setPlan(plan.map((x) => x.id === p.id ? { ...x, done: !x.done } : x))} />
                    <PlanTitle value={p.title} done={p.done} now={p.id === nowId} onChange={(t) => setPlan(plan.map((x) => x.id === p.id ? { ...x, title: t } : x))} />
                    {p.id !== nowId && !p.done && <button className="btn" style={{ minHeight: 26, fontSize: 11, padding: '0 8px' }} onClick={() => store.set('now', p.id)}>Start</button>}
                    <button className="btn btn-ghost" aria-label="Move up" style={{ minHeight: 26, padding: 4 }} onClick={() => move(i, -1)}><Icon name="up" size={14} /></button>
                    <button className="btn btn-ghost" aria-label="Move down" style={{ minHeight: 26, padding: 4 }} onClick={() => move(i, 1)}><Icon name="down" size={14} /></button>
                    <button className="btn btn-ghost" aria-label="Remove" style={{ minHeight: 26, padding: 4 }} onClick={() => setPlan(plan.filter((x) => x.id !== p.id))}><Icon name="close" size={13} /></button>
                  </li>))}
              </ol>
              <button className="btn btn-ghost" style={{ alignSelf: 'flex-start', color: 'var(--accent-text)', minHeight: 34, padding: '0 8px' }} onClick={() => setPlan([...plan, { id: `n${Date.now()}`, title: 'New item', done: false }])}>+ Add item</button>

              <h3 className="section-title" style={{ borderTop: '1px solid var(--line)', paddingTop: 16, marginTop: 4 }}>Sound effects</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                {SOUNDS.map((snd, i) => (
                  <button key={snd.id} className="btn btn-wrap" style={{ minHeight: 58, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', padding: 8, gap: 2 }} onClick={() => playSfx(i)}>
                    <span style={{ color: 'var(--accent-text)', fontWeight: 700, fontSize: 11 }}>{i + 1}</span><span style={{ fontSize: 12 }}>{snd.name}</span>
                  </button>))}
                <label className="btn btn-wrap" style={{ minHeight: 58, flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', padding: 8, gap: 2, cursor: 'pointer' }}
                  onClick={(e) => { if (customSound && !(e.target as HTMLElement).closest('[data-replace]')) { e.preventDefault(); playSfx(8); } }}>
                  <span style={{ color: 'var(--accent-text)', fontWeight: 700, fontSize: 11 }}>9</span>
                  <span style={{ fontSize: 12 }}>{sfxBusy || customSound?.name || 'Upload sound'}</span>
                  {customSound && <span data-replace className="muted" style={{ fontSize: 10, textDecoration: 'underline' }}>Replace</span>}
                  <input type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadSound(f); e.target.value = ''; }} />
                </label>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>Also in the bottom dock · Keys 1–9 play live, M drops a marker.</span>

              <h3 className="section-title" style={{ borderTop: '1px solid var(--line)', paddingTop: 16, marginTop: 4 }}>Virtual Set</h3>
              <span className="muted" style={{ fontSize: 12 }}>{recording ? 'Locked while recording.' : 'One room across all seats with a shared desk.'}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {SETS.map((s) => (
                  <button key={s.id} className="set-tile" aria-pressed={set === s.id} disabled={(live.status !== 'live' && s.id === 'blur') || recording} onClick={() => store.set('set', s.id)}
                    style={{ backgroundImage: isRoomSet(s.id) ? `linear-gradient(transparent 40%, rgba(0,0,0,.55)), url(/sets/${s.id}-preview.jpg)` : undefined, backgroundColor: isRoomSet(s.id) ? undefined : 'var(--panel-2)', minHeight: isRoomSet(s.id) ? 72 : 46 }}>
                    {s.name}
                  </button>))}
              </div>

              <h3 className="section-title" style={{ borderTop: '1px solid var(--line)', paddingTop: 16, marginTop: 4 }}>Audio & Video</h3>
              {recording && <span className="muted" style={{ fontSize: 12 }}>Devices are locked while recording.</span>}
              <MicMeter stream={d.stream} />
              <label className="field">Noise cancellation
                <select className="select" value={d.noise} disabled={recording} onChange={(e) => d.setNoise(e.target.value as typeof d.noise)}>
                  <option value="off">Off</option><option value="standard">Standard</option><option value="strong">Strong</option>
                </select>
              </label>
              <label className="gb-check"><input type="checkbox" disabled={recording} checked={d.echoCancel} onChange={(e) => d.setEchoCancel(e.target.checked)} />Echo cancellation</label>
              <label className="gb-check"><input type="checkbox" disabled={recording} checked={d.hd} onChange={(e) => d.setHd(e.target.checked)} />1080p camera (off = 720p)</label>
              <label className="field">Microphone
                <select className="select" disabled={recording} value={d.micId} onChange={(e) => d.setMicId(e.target.value)}>{d.lists.mics.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}</select>
              </label>
              <label className="field">Speakers
                <select className="select" value={d.speakerId} onChange={(e) => d.setSpeakerId(e.target.value)}>{d.lists.speakers.map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Speakers'}</option>)}</select>
              </label>
              <label className="field">Camera
                <select className="select" disabled={recording} value={d.camId} onChange={(e) => d.setCamId(e.target.value)}>{d.lists.cams.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label || 'Camera'}</option>)}</select>
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <select className="select" aria-label="What's wrong?" value={symptom} onChange={(e) => setSymptom(e.target.value as Symptom)} style={{ flex: 1, minWidth: 140 }}>
                  {SYMPTOMS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
                <button className="btn btn-primary" onClick={runFix}>Fix this</button>
                <button className="btn" onClick={() => testTone(d.speakerId)}>Beep</button>
              </div>
              {fix && <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>{fix.map((s) => <li key={s.label} style={{ color: s.ok ? 'var(--good)' : 'var(--warn)' }}>{s.label}{s.note ? ` — ${s.note}` : ''}</li>)}</ul>}
              <details open={checks.some((c) => !c.ok)}>
                <summary style={{ cursor: 'pointer', fontSize: 13, color: checks.some((c) => !c.ok) ? 'var(--warn)' : 'var(--good)' }}>
                  Diagnostics · {checks.length ? (checks.every((c) => c.ok) ? 'all checks passed' : `${checks.filter((c) => c.ok).length}/${checks.length} passed`) : 'checking…'}
                </summary>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 10, marginTop: 8 }}>
                  {checks.map((c) => (
                    <div key={c.label}>
                      <div className="muted" style={{ fontSize: 11 }}>{c.label}</div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{c.value}</div>
                      {c.note && <div style={{ fontSize: 11, color: c.ok ? 'var(--good)' : 'var(--warn)' }}>{c.note}</div>}
                    </div>))}
                </div>
              </details>
            </>)}
          </aside>
        )}
      </div>

      {/* Bottom dock is ALWAYS pinned at the bottom of the 100dvh studio */}
      <div className="studio-dock-wrap">{Controls}</div>
    </div>
  );
}

function PlanTitle({ value, done, now, onChange }: { value: string; done: boolean; now: boolean; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className="input" aria-label="Plan item" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onChange(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    style={{ flex: 1, minWidth: 0, minHeight: 30, padding: '2px 6px', fontSize: 13, border: 0, background: 'transparent', textDecoration: done ? 'line-through' : 'none', fontWeight: now ? 700 : 400 }} />;
}

/** One person's tile: video, audio, overlay, subtle name badge and live muted/hidden status. */
function PersonTile({ p, style, mirror, localTrack, hidden, mutedAudio, sinkId, showNameBadge, overlay, face, register, pip }: {
  p: Person; mirror: boolean; pip?: MediaStreamTrack; style: React.CSSProperties; localTrack?: MediaStreamTrack; hidden: boolean; mutedAudio: boolean; sinkId: string;
  showNameBadge?: boolean; overlay?: Overlay; face?: FaceBox; register: (el: HTMLVideoElement | null) => void;
}) {
  const v = useRef<HTMLVideoElement | null>(null); const a = useRef<HTMLAudioElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, vw: 0, vh: 0 });
  const track = p.isLocal ? localTrack : p.video;
  useEffect(() => { if (v.current) v.current.srcObject = track ? new MediaStream([track]) : null; }, [track]);
  useEffect(() => { if (a.current) a.current.srcObject = p.audio ? new MediaStream([p.audio]) : null; }, [p.audio]);
  useEffect(() => { if (a.current) a.current.muted = mutedAudio; }, [mutedAudio]);
  useEffect(() => { const el = a.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null; if (el?.setSinkId && sinkId) void el.setSinkId(sinkId).catch(() => {}); }, [sinkId]);
  const ref = useCallback((el: HTMLVideoElement | null) => { v.current = el; register(el); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = v.current; if (!el) return;
    const upd = () => setBox({ w: el.clientWidth, h: el.clientHeight, vw: el.videoWidth, vh: el.videoHeight });
    const ro = new ResizeObserver(upd); ro.observe(el); el.addEventListener('loadedmetadata', upd); el.addEventListener('resize', upd);
    return () => { ro.disconnect(); el.removeEventListener('loadedmetadata', upd); el.removeEventListener('resize', upd); };
  }, []);
  let sticker: React.ReactNode = null;
  if (overlay && box.vw && !hidden) {
    const s = Math.max(box.w / box.vw, box.h / box.vh); const pw = box.vw * s, ph = box.vh * s;
    const pos = place(overlay, face, pw, ph, mirror);
    sticker = <span aria-hidden style={{ position: 'absolute', left: (box.w - pw) / 2 + pos.x, top: (box.h - ph) / 2 + pos.y, fontSize: pos.size, lineHeight: 1, transform: 'translate(-50%, -50%)', pointerEvents: 'none', transition: 'left .12s linear, top .12s linear' }}>{overlay.emoji}</span>;
  }
  const camOff = !track || track.readyState === 'ended' || !track.enabled;
  return (
    <div className="tile" style={style}>
      <video ref={ref} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', transform: mirror ? 'scaleX(-1)' : undefined, visibility: hidden ? 'hidden' : 'visible' }} />
      {hidden && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, textAlign: 'center', fontSize: 13 }} className="muted">🙈 Hidden until reveal</div>}
      {!hidden && camOff && <div aria-hidden style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8, color: 'var(--muted)' }}>
        <span style={{ width: 48, height: 48, borderRadius: '50%', background: hostColor(p.name, p.identity), color: '#0B0C10', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-head)', fontWeight: 800, fontSize: 20 }}>{(p.name || '?')[0].toUpperCase()}</span>
      </div>}
      {mutedAudio && <span className="tile-status">🔇 Muted for you</span>}
      {showNameBadge && (
        <span className="tile-badge">
          <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
          {p.isLocal ? `${p.name} (you)` : p.name}
        </span>
      )}
      {sticker}
      {pip && !hidden && <PipVideo track={pip} />}
      {!p.isLocal && <audio ref={a} autoPlay />}
    </div>
  );
}

function ScreenView({ track, register }: { track: MediaStreamTrack; register: (el: HTMLVideoElement | null) => void }) {
  const ref = useCallback((el: HTMLVideoElement | null) => { register(el); if (el) el.srcObject = new MediaStream([track]); }, [track]); // eslint-disable-line react-hooks/exhaustive-deps
  return <video ref={ref} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }} />;
}

/** Topics (C1–C3): today's headlines and evergreen debates. */
function Topics({ session, store, me, onAdd, onShow }: { session: string; store: import('@/lib/sync').SharedStore; me: string; onAdd: (t: string) => void; onShow: (t: string) => void }) {
  const [data, setData] = useState<{ news: { section: string; title: string; source: string; link: string }[]; debates: string[] } | null>(null);
  const [filter, setFilter] = useState('All');
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [lift, setLift] = useState<Record<string, number>>({});
  useEffect(() => { fetch('/api/topics').then((r) => r.json()).then(setData).catch(() => setData({ news: [], debates: [] })); }, []);
  useEffect(() => { fetch(`/api/analytics?session=${session}`).then((r) => r.json()).then((j) => setLift(j.insights?.topicLift ?? {})).catch(() => {}); }, [session]);
  const fit = (t: string) => topicFit(t, lift);
  const works = (t: string) => (fit(t)?.lift ?? 0) >= 1.15;
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40);
  const votes = (t: string) => Object.keys(store.under(`up.${key(t)}.`)).length;
  const mine = (t: string) => !!store.get(`up.${key(t)}.${me}`);
  if (!data) return <span className="muted">Loading…</span>;
  const items = [...data.debates.map((t) => ({ t, tag: 'Debate', sub: '', link: '' })), ...data.news.map((n) => ({ t: n.title, tag: n.section, sub: n.source, link: n.link }))]
    .filter((x) => filter === 'All' || x.tag === filter || (filter === 'Works for us' && works(x.t)))
    .sort((a, b) => votes(b.t) - votes(a.t) || (fit(b.t)?.lift ?? 1) - (fit(a.t)?.lift ?? 1));
  const tags = ['All', ...(Object.keys(lift).length ? ['Works for us'] : []), 'Debate', ...new Set(data.news.map((n) => n.section))];
  return (<>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{tags.map((t) => <button key={t} className="gb-chip-btn" aria-pressed={filter === t} onClick={() => setFilter(t)}>{t}</button>)}</div>
    {!data.news.length && filter === 'All' && <span className="muted" style={{ fontSize: 13 }}>Headlines couldn’t load right now — showing debates.</span>}
    {items.map((x) => (
      <div key={x.tag + x.t} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid var(--line)' }}>
        <button className="btn" aria-pressed={mine(x.t)} title="Upvote" style={{ minHeight: 42, minWidth: 48, flexDirection: 'column', gap: 0, padding: 4, background: mine(x.t) ? 'var(--accent)' : undefined, color: mine(x.t) ? '#0B0C10' : undefined }}
          onClick={() => store.set(`up.${key(x.t)}.${me}`, mine(x.t) ? null : 1)}>▲<span style={{ fontSize: 12 }}>{votes(x.t)}</span></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.5 }}>{x.tag.toUpperCase()}</span>
          {works(x.t) && <span className="pill" title={`${fit(x.t)!.topic} videos get ${fit(x.t)!.lift.toFixed(1)}× typical views`} style={{ marginLeft: 6, color: 'var(--good)' }}>WORKS FOR US · {fit(x.t)!.lift.toFixed(1)}×</span>}
          <div style={{ marginTop: 2 }}>{x.link ? <a href={x.link} target="_blank" rel="noreferrer" style={{ color: 'var(--text)', textDecoration: 'none' }}>{x.t}</a> : x.t}</div>
          {x.sub && <div className="muted" style={{ fontSize: 12 }}>{x.sub}</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button className="btn" style={{ minHeight: 30, fontSize: 12, padding: '0 10px' }} onClick={() => onShow(x.t)}>Show on screen</button>
          <button className="btn" style={{ minHeight: 30, fontSize: 12, padding: '0 10px' }} disabled={added.has(x.t)} onClick={() => { onAdd(x.t); setAdded(new Set(added).add(x.t)); }}>{added.has(x.t) ? 'Added' : 'Add to plan'}</button>
        </div>
      </div>))}
  </>);
}

function MicMeter({ stream }: { stream: MediaStream | null }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = stream?.getAudioTracks()[0]; if (!t) return;
    const ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 1024; ctx.createMediaStreamSource(new MediaStream([t])).connect(a);
    const buf = new Float32Array(a.fftSize); let raf = 0;
    const loop = () => { a.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v)); if (bar.current) { bar.current.style.width = `${Math.min(100, Math.sqrt(p) * 110)}%`; bar.current.style.background = p > 0.9 ? 'var(--rec)' : 'var(--good)'; } raf = requestAnimationFrame(loop); };
    loop(); return () => { cancelAnimationFrame(raf); void ctx.close(); };
  }, [stream]);
  return (<div><span className="muted" style={{ fontSize: 12 }}>Mic level</span><div style={{ height: 6, borderRadius: 3, background: 'var(--panel-2)', marginTop: 4 }}><div ref={bar} style={{ height: 6, borderRadius: 3, width: 0, transition: 'width .08s linear' }} /></div></div>);
}

function TitleField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => { const t = v.trim(); if (t && t !== value) onChange(t); else setV(value); };
  return <input className="studio-title" aria-label="Episode title" title="Click to rename episode" value={v} size={Math.max(8, v.length + 1)} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setV(value); (e.target as HTMLInputElement).blur(); } }} />;
}

function PipVideo({ track }: { track: MediaStreamTrack }) {
  const ref = useCallback((el: HTMLVideoElement | null) => { if (el) el.srcObject = new MediaStream([track]); }, [track]);
  return <video ref={ref} autoPlay muted playsInline title="Phone camera" style={{ position: 'absolute', right: 10, bottom: 10, width: '30%', aspectRatio: '9 / 16', maxHeight: '45%', objectFit: 'cover', borderRadius: 12, border: '2px solid rgba(255,255,255,.7)', boxShadow: '0 8px 24px rgba(0,0,0,.5)', background: '#000' }} />;
}
