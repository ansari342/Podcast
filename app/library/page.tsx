'use client';
import { useEffect, useState } from 'react';
import { TopNav } from '@/components/TopNav';
import { downloadEpisode, downloadJoined, downloadParts, type EpisodeFile } from '@/lib/recorder/download';

type Part = { id: string; chunks: number; bytes: number };
type Track = { person: string; track: string; chunks: number; bytes: number; ext: string; parts?: Part[] };
type Mark = { t: number; by: string; type?: string; label?: string };
type Session = { id: string; last: number; meta: { title?: string; startedAt?: number; durationMs?: number; people?: Record<string, string>; markers?: Mark[]; events?: Mark[] } | null; tracks: Track[] };

const LABEL: Record<string, string> = { active: 'Episode video', camera_raw: 'Camera', mic_raw: 'Mic (raw)', mic_clean: 'Mic (cleaned)', screen: 'Shared screen', phone: 'Phone camera' };
const tc = (ms: number) => { const s = Math.max(0, ms / 1000); const p = (n: number) => String(Math.floor(n)).padStart(2, '0'); return `${p(s / 3600)}:${p((s / 60) % 60)}:${p(s % 60)}.${String(Math.floor(ms % 1000)).padStart(3, '0')}`; };
function saveText(name: string, text: string, type: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000); }
function marksText(s: Session, kind: 'csv' | 'json') {
  const rows = [...(s.meta?.markers ?? []).map((m) => ({ ...m, type: 'marker', label: '' })), ...(s.meta?.events ?? [])].sort((a, b) => a.t - b.t);
  return kind === 'json' ? JSON.stringify(rows, null, 2)
    : ['timecode,seconds,type,label,by', ...rows.map((r) => [tc(r.t), (r.t / 1000).toFixed(3), r.type, JSON.stringify(r.label ?? ''), JSON.stringify(r.by ?? '')].join(','))].join('\n');
}
function exportMarks(s: Session, kind: 'csv' | 'json') {
  const rows = [...(s.meta?.markers ?? []).map((m) => ({ ...m, type: 'marker', label: '' })), ...(s.meta?.events ?? [])].sort((a, b) => a.t - b.t);
  const base = (s.meta?.title ?? s.id).replace(/[^\w -]+/g, '');
  if (kind === 'json') return saveText(`${base} - markers.json`, JSON.stringify(rows, null, 2), 'application/json');
  saveText(`${base} - markers.csv`, ['timecode,seconds,type,label,by', ...rows.map((r) => [tc(r.t), (r.t / 1000).toFixed(3), r.type, JSON.stringify(r.label ?? ''), JSON.stringify(r.by ?? '')].join(','))].join('\n'), 'text/csv');
}
const mb = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const personName = (p: string) => p.replace(/-p[a-z0-9]{6,}$/, '') || p;

/** Library (L1–L2): latest episode expanded, older episodes collapsible; clear danger styling for Delete. */
export default function Library() {
  const [data, setData] = useState<Session[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const load = () => fetch('/api/library').then(async (r) => { if (!r.ok) throw new Error(r.status === 501 ? 'Recording storage isn’t set up yet.' : 'Couldn’t load the library.'); return r.json(); })
    .then((j) => { setData(j.sessions); setUsage({ used: j.usedBytes, limit: j.limitBytes }); }).catch((e) => setErr(e.message));
  const remove = async (id: string) => { setConfirmDel(null); setBusy((b) => ({ ...b, [id]: 'Deleting…' })); await fetch(`/api/library?session=${id}`, { method: 'DELETE' }); await load(); };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const listFor = (s: Session, t: Track) => async (part?: string) => {
    const q = new URLSearchParams({ session: s.id, person: t.person, track: t.track, ...(part ? { part } : {}) });
    const r = await fetch(`/api/library/files?${q}`); if (!r.ok) throw new Error(`Couldn’t list the files (${r.status})`);
    const { parts } = (await r.json()) as { parts: { part: string; urls: string[]; sizes: number[] }[] };
    return { urls: parts.flatMap((p) => p.urls), sizes: parts.flatMap((p) => p.sizes) };
  };

  const download = async (s: Session, t: Track, key: string) => {
    const name = `${(s.meta?.title ?? s.id).replace(/[^\w -]+/g, '')} - ${t.track === 'active' ? 'Everyone' : personName(t.person)} - ${LABEL[t.track] ?? t.track}`;
    const list = listFor(s, t);
    setBusy((b) => ({ ...b, [key]: 'Preparing…' }));
    const res = t.parts && t.parts.length > 1
      ? await downloadParts(t.parts, list, name, t.ext, (label) => setBusy((b) => ({ ...b, [key]: label })))
      : await downloadJoined(() => list(), name, t.ext, (pct) => setBusy((b) => ({ ...b, [key]: `${pct}%` })));
    setBusy((b) => { const c = { ...b }; if (typeof res === 'number' && res > 0) c[key] = `Saved · ${res} chunk${res > 1 ? 's' : ''} unreadable`; else delete c[key]; return c; });
  };

  const downloadAll = async (s: Session) => {
    const key = `all/${s.id}`; const title = (s.meta?.title ?? s.id).replace(/[^\w -]+/g, '').trim() || s.id;
    const date = new Date(s.meta?.startedAt ?? s.last).toISOString().slice(0, 10);
    const files: EpisodeFile[] = s.tracks.map((t) => ({ kind: 'track', ext: t.ext, name: `${t.track === 'active' ? 'Everyone' : personName(t.person)} - ${LABEL[t.track] ?? t.track}`,
      parts: t.parts && t.parts.length ? t.parts.map((p) => p.id) : [''], list: (part: string) => listFor(s, t)(part || undefined) }));
    if (s.meta?.markers?.length || s.meta?.events?.length)
      files.push({ kind: 'text', name: 'markers.csv', text: marksText(s, 'csv'), type: 'text/csv' }, { kind: 'text', name: 'markers.json', text: marksText(s, 'json'), type: 'application/json' });
    setBusy((b) => ({ ...b, [key]: 'Preparing…' }));
    const res = await downloadEpisode(`${title} (${date})`, files, (label) => setBusy((b) => ({ ...b, [key]: label })));
    setBusy((b) => { const c = { ...b }; delete c[key];
      if (res && res.failed.length) c[key] = `Failed: ${res.failed.join(', ')} — tap to retry`;
      else if (res && res.missing) c[key] = `Saved · ${res.missing} chunk${res.missing > 1 ? 's' : ''} unreadable`;
      else if (res) c[key] = 'Saved ✓';
      return c; });
  };
  const fail = (key: string) => (e: unknown) => { console.error('Download failed', key, e); setBusy((b) => ({ ...b, [key]: 'Failed — tap to retry' })); };

  return (
    <div className="app-shell">
      <TopNav current="library" />
      <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 24px 64px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <h1 style={{ fontSize: 32 }}>Library</h1>
        {usage && (<div className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
            <span className="muted">Cloud storage</span>
            <strong>{mb(usage.used)} of {mb(usage.limit)} used</strong>
          </div>
          <div style={{ height: 7, borderRadius: 4, background: 'var(--panel-2)', overflow: 'hidden' }}>
            <div style={{ height: 7, borderRadius: 4, width: `${Math.min(100, (usage.used / usage.limit) * 100)}%`, background: usage.used / usage.limit > 0.85 ? 'var(--rec)' : 'var(--accent)' }} />
          </div>
        </div>)}
        {err && <p className="muted">{err}</p>}
        {!data && !err && <p className="muted">Loading…</p>}
        {data?.length === 0 && <p className="muted">No recordings yet.</p>}
        {data?.map((s, idx) => {
          const order = (t: Track) => ['active', 'camera_raw', 'phone', 'mic_clean', 'mic_raw', 'screen'].indexOf(t.track);
          const tracks = [...s.tracks].sort((a, b) => order(a) - order(b) || a.person.localeCompare(b.person));
          const isOpen = expanded[s.id] ?? idx === 0;
          const totalBytes = s.tracks.reduce((a, t) => a + t.bytes, 0);
          return (
            <section key={s.id} className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-ghost" style={{ padding: '4px 8px', minHeight: 34, color: 'var(--text)', fontWeight: 700, fontSize: 20, fontFamily: 'var(--font-head)' }}
                  onClick={() => setExpanded((e) => ({ ...e, [s.id]: !isOpen }))}>
                  <span className="muted" style={{ fontSize: 13 }}>{isOpen ? '▾' : '▸'}</span>
                  {s.meta?.title ?? 'Untitled episode'}
                </button>
                <span className="muted" style={{ fontSize: 13 }}>{new Date(s.meta?.startedAt ?? s.last).toLocaleString()}{s.meta?.durationMs ? ` · ${Math.round(s.meta.durationMs / 60000)} min` : ''} · {tracks.length} tracks</span>
                <span style={{ flex: 1 }} />
                {(() => { const k = `all/${s.id}`; const b = busy[k]; const idle = !b || b.startsWith('Failed') || b.startsWith('Saved');
                  return <button className="btn btn-primary" style={{ minHeight: 38 }} disabled={!idle || !s.tracks.length} title="Pick a folder; every file of this episode is saved into it" onClick={() => downloadAll(s).catch(fail(k))}>{b ?? `Download all · ${mb(totalBytes)}`}</button>; })()}
                {confirmDel === s.id
                  ? <><span style={{ fontSize: 13, color: 'var(--warn)' }}>Delete for everyone?</span><button className="btn btn-rec" style={{ borderRadius: 10, minHeight: 36 }} onClick={() => remove(s.id)}>Delete</button><button className="btn" style={{ minHeight: 36 }} onClick={() => setConfirmDel(null)}>Keep</button></>
                  : <button className="btn btn-danger-ghost" style={{ minHeight: 38 }} disabled={!!busy[s.id]} onClick={() => setConfirmDel(s.id)}>{busy[s.id] ?? 'Delete'}</button>}
              </div>
              {isOpen && (<>
                {(s.meta?.markers?.length || s.meta?.events?.length) ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                    <span style={{ flex: 1, fontSize: 14 }}><strong>Markers and events</strong> <span className="muted">· {s.meta?.markers?.length ?? 0} markers, {s.meta?.events?.length ?? 0} events</span></span>
                    <button className="btn" style={{ minHeight: 34, fontSize: 13 }} onClick={() => exportMarks(s, 'csv')}>CSV</button>
                    <button className="btn" style={{ minHeight: 34, fontSize: 13 }} onClick={() => exportMarks(s, 'json')}>JSON</button>
                  </div>) : null}
                {tracks.map((t) => {
                  const base = `${s.id}/${t.person}/${t.track}`;
                  const parts = t.parts && t.parts.length > 1 ? t.parts : null;
                  const b = busy[base];
                  return (
                    <div key={base} style={{ display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                      <span style={{ flex: 1, fontSize: 14 }}><strong>{t.track === 'active' ? 'Everyone' : personName(t.person)}</strong> <span className="muted">· {LABEL[t.track] ?? t.track} · {mb(t.bytes)}{parts ? ` · ${parts.length} parts` : ''}</span></span>
                      <button className="btn" style={{ minHeight: 34, fontSize: 13 }} disabled={!!b && !b.startsWith('Failed') && !b.startsWith('Saved')} onClick={() => download(s, t, base).catch(fail(base))}>{b ?? 'Download'}</button>
                    </div>);
                })}
              </>)}
            </section>);
        })}
      </main>
    </div>
  );
}
