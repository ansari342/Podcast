'use client';
import { useEffect, useRef, useState } from 'react';
import { TopNav } from '@/components/TopNav';
import { fmtLift, fmtNum, topicFit, videosFromCsv, type AnalyticsData, type Group, type Insights, type VideoStat } from '@/lib/analytics';
import { unzipText } from '@/lib/unzip';

type YT = { configured: boolean; connected: boolean; channelTitle?: string; connectedBy?: string; syncedAt?: number; lastError?: string };
type Resp = { data: AnalyticsData | null; insights: Insights | null; youtube?: YT; storage?: boolean; error?: string };

/** Analytics (C2, C4): YouTube Studio export in → what works on the channel → ideas for this week's agenda. */
export default function Analytics() {
  const [r, setR] = useState<Resp | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ideas, setIdeas] = useState<string[]>([]);
  const [sent, setSent] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const [yt, setYt] = useState<{ busy?: boolean; msg?: string; err?: string }>({});
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('yt') || q.get('yt_error')) { setYt({ msg: q.get('yt') ? 'YouTube connected.' : undefined, err: q.get('yt_error') ?? undefined }); history.replaceState(null, '', '/analytics'); }
  }, []);
  const syncNow = async () => {
    setYt({ busy: true }); const res = await fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sync: true }) });
    const j = await res.json(); if (res.ok) { setR(j); setYt({ msg: `Synced ${j.data?.videos.length ?? 0} videos.` }); } else setYt({ err: j.error ?? 'Sync failed.' });
  };
  const disconnect = async () => { setConfirmUnlink(false); await fetch('/api/analytics?youtube=1', { method: 'DELETE' }); await load(); };
  const load = () => fetch('/api/analytics').then((x) => x.json()).then(setR).catch(() => setR({ data: null, insights: null, error: 'Couldn’t load analytics.' }));
  useEffect(() => { void load(); }, []);

  // This week's suggestions + the current headlines that best fit what works (C4).
  useEffect(() => {
    const ins = r?.insights; if (!ins) return;
    setPicked(new Set(ins.week));
    fetch('/api/topics').then((x) => x.json()).then((t: { news: { title: string }[]; debates: string[] }) => {
      const all = [...t.debates, ...t.news.map((n) => n.title)].map((title) => ({ title, fit: topicFit(title, ins.topicLift) }))
        .filter((x) => x.fit && x.fit.lift >= 1.15).sort((a, b) => b.fit!.lift - a.fit!.lift).slice(0, 5);
      setIdeas(all.map((x) => `Topic: ${x.title}`.slice(0, 135)));
    }).catch(() => {});
  }, [r?.insights]);

  const upload = async (files: FileList | File[]) => {
    setMsg(''); setSent(''); setBusy(true);
    try {
      const videos: VideoStat[] = []; const names: string[] = []; const errs: string[] = [];
      for (const f of Array.from(files)) {
        const texts = /\.zip$/i.test(f.name) ? await unzipText(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
        const table = texts.filter((t) => !/chart data|totals/i.test(t.name));
        for (const t of table.length ? table : texts) { try { videos.push(...videosFromCsv(t.text)); names.push(f.name); } catch (e) { errs.push((e as Error).message); } }
      }
      if (!videos.length) throw new Error(errs[0] ?? 'No videos found.');
      const res = await fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ videos, from: names.join(', ') }) });
      const j = await res.json(); if (!res.ok) throw new Error(j.error ?? 'Upload failed.');
      setR(j); setMsg(`Imported ${videos.length} videos.`);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  const sendToAgenda = async () => {
    const add = [...picked]; if (!add.length) return;
    const res = await fetch('/api/agenda', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ add }) });
    setSent(res.ok ? `Added ${add.length} to this week’s agenda. Open the studio and it’s in the Plan.` : 'Couldn’t add to the agenda.');
  };
  const editTopics = async (v: VideoStat, text: string) => {
    const topics = text.split(',').map((t) => t.trim()).filter(Boolean); if (topics.join(',') === v.topics.join(',')) return;
    const res = await fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topics: { [v.id]: topics } }) });
    if (res.ok) setR(await res.json());
  };
  const setFormat = async (v: VideoStat, format: string) => {
    const res = await fetch('/api/analytics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ format: { [v.id]: format } }) });
    if (res.ok) setR(await res.json());
  };
  const clear = async () => { setConfirmClear(false); await fetch('/api/analytics', { method: 'DELETE' }); await load(); };

  const ins = r?.insights; const toggle = (s: string) => { const n = new Set(picked); if (n.has(s)) n.delete(s); else n.add(s); setPicked(n); };

  return (
    <>
      <TopNav current="analytics" />
      <main style={{ maxWidth: 960, margin: '0 auto', padding: '32px 24px', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: 32 }}>Analytics</h1>
          {r?.data && <span className="muted" style={{ fontSize: 13 }}>{r.data.videos.length} videos · updated {new Date(r.data.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
        </div>

        <section className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <strong>{r?.youtube?.connected ? `YouTube: ${r.youtube.channelTitle}` : 'Connect the channel'}</strong>
              <div className="muted" style={{ fontSize: 13 }}>{r?.youtube?.connected
                ? `Connected by ${r.youtube.connectedBy} · ${r.youtube.syncedAt ? `synced ${new Date(r.youtube.syncedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'not synced yet'} · refreshes on its own every 6 hours`
                : 'Sign in with the Google account that owns the channel. Read-only: views, watch time, retention, subscribers.'}</div>
            </div>
            {r?.youtube?.connected
              ? <><button className="btn btn-primary" disabled={yt.busy} onClick={syncNow}>{yt.busy ? 'Syncing…' : 'Sync now'}</button>
                {confirmUnlink ? <><button className="btn btn-rec" style={{ borderRadius: 8 }} onClick={disconnect}>Disconnect</button><button className="btn" onClick={() => setConfirmUnlink(false)}>Keep</button></>
                  : <button className="btn" style={{ background: 'transparent' }} onClick={() => setConfirmUnlink(true)}>Disconnect</button>}</>
              : <a className="btn btn-primary" aria-disabled={r?.youtube?.configured === false} href="/api/analytics/youtube/connect">Connect YouTube</a>}
          </div>
          {r?.youtube && !r.youtube.configured && !r.youtube.connected && <span style={{ color: 'var(--warn)', fontSize: 13 }}>Google sign-in isn’t set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel).</span>}
          {r?.youtube?.lastError && !yt.err && <span style={{ color: 'var(--warn)', fontSize: 13 }}>Last sync failed: {r.youtube.lastError}</span>}
          {yt.msg && <span style={{ color: 'var(--good)', fontSize: 13 }}>{yt.msg}</span>}
          {yt.err && <span style={{ color: 'var(--warn)', fontSize: 13 }}>{yt.err}</span>}
        </section>

        <section className="panel" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }}
          style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10, border: `1px dashed ${drag ? 'var(--accent)' : 'var(--line)'}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220 }}><strong>Studio export (optional)</strong><div className="muted" style={{ fontSize: 13 }}>Adds impressions and click-through rate, which the API doesn’t share. Also works without connecting.</div></div>
            <input ref={file} type="file" accept=".csv,.zip,text/csv,application/zip" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
            <button className="btn" disabled={busy || r?.storage === false} onClick={() => file.current?.click()}>{busy ? 'Reading…' : 'Upload export'}</button>
          </div>
          <ol className="muted" style={{ margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 1.6 }}>
            <li>YouTube Studio → <strong>Analytics</strong> → <strong>Advanced mode</strong> (top right).</li>
            <li>Pick the <em>Lifetime</em> range, keep the <strong>Content</strong> tab, and add metrics if you like: Impressions, Impressions click-through rate, Average percentage viewed, Subscribers, Stayed to watch.</li>
            <li><strong>Export current view</strong> → <strong>Comma-separated values (.csv)</strong>, then drop the .zip here (or just “Table data.csv”).</li>
          </ol>
          <span className="muted" style={{ fontSize: 12 }}>Use the <strong>Lifetime</strong> range. Without YouTube connected, each upload replaces the last one; when connected, it only adds impressions and click-through rate. Topics and formats you fix by hand are kept.</span>
          {r?.storage === false && <span style={{ color: 'var(--warn)', fontSize: 13 }}>Storage isn’t set up, so uploads can’t be saved.</span>}
          {msg && <span style={{ fontSize: 13, color: msg.startsWith('Imported') ? 'var(--good)' : 'var(--warn)' }}>{msg}</span>}
        </section>

        {!r && <p className="muted">Loading…</p>}
        {r?.error && <p className="muted">{r.error}</p>}

        {ins && (<>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
            <Stat label="Views" value={fmtNum(ins.summary.views)} />
            <Stat label="Watch time" value={`${fmtNum(ins.summary.watchHours)} h`} />
            <Stat label="Subscribers" value={`${ins.summary.subs >= 0 ? '+' : ''}${fmtNum(ins.summary.subs)}`} />
            <Stat label="Videos" value={`${ins.summary.long} long · ${ins.summary.shorts} Shorts`} />
          </div>

          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ fontSize: 22 }}>What’s working</h2>
            {!ins.insights.length && <p className="muted">Not enough videos yet to see patterns. Upload a longer date range.</p>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              {ins.insights.map((x) => (
                <div key={x.title} className="panel" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 6, borderLeft: `3px solid ${x.tone === 'good' ? 'var(--good)' : x.tone === 'bad' ? 'var(--rec)' : 'var(--line)'}` }}>
                  <span className="muted" style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.5 }}>{x.tone === 'good' ? '▲ WORKING' : x.tone === 'bad' ? '▼ NOT WORKING' : '● GOOD TO KNOW'}</span>
                  <strong>{x.title}</strong><span className="muted" style={{ fontSize: 14 }}>{x.body}</span>
                </div>))}
            </div>
          </section>

          <section className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 22, flex: 1 }}>For this week’s agenda</h2>
              <button className="btn btn-primary" disabled={!picked.size} onClick={sendToAgenda}>Add {picked.size || ''} to this week’s agenda</button>
            </div>
            {[...ins.week, ...ideas].map((w) => (
              <label key={w} style={{ display: 'flex', gap: 10, alignItems: 'center', borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                <input type="checkbox" checked={picked.has(w)} onChange={() => toggle(w)} /><span>{w}</span>
              </label>))}
            {!ins.week.length && !ideas.length && <span className="muted">No suggestions yet.</span>}
            {ideas.length > 0 && <span className="muted" style={{ fontSize: 12 }}>“Topic:” lines are today’s headlines and debates that match your best topics. Tick the ones you want.</span>}
            {sent && <span style={{ fontSize: 13, color: sent.startsWith('Added') ? 'var(--good)' : 'var(--warn)' }}>{sent}</span>}
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
            <Bars title="Topics" note="Views vs a typical upload of the same format (1× = typical)" rows={ins.topics} />
            <Bars title="Shorts vs long form" note="Median views" rows={ins.formats} value={(g) => fmtNum(g.medianViews)} width={(g, max) => g.medianViews / max} />
            {ins.lengths.length > 1 && <Bars title="Episode length" note="Long form, views vs typical" rows={ins.lengths} />}
            {ins.days.length > 1 && <Bars title="Publish day" note="Views vs typical" rows={ins.days} />}
          </div>

          <section className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontSize: 22 }}>Top videos</h2>
            <span className="muted" style={{ fontSize: 12 }}>Ranked against the typical video of the same format. Topics are guessed from the title; click to fix them (comma-separated) and the insights update.</span>
            {ins.top.map((v) => (
              <div key={v.id} style={{ display: 'flex', gap: 12, alignItems: 'center', borderTop: '1px solid var(--line)', paddingTop: 8, flexWrap: 'wrap' }}>
                <button className="pill" title="Wrong format? Click to switch Short / Long / Live" style={{ border: 0, cursor: 'pointer' }} onClick={() => setFormat(v, v.format === 'short' ? 'long' : v.format === 'long' ? 'live' : 'short')}>{v.format === 'short' ? 'SHORT' : v.format === 'live' ? 'LIVE' : 'LONG'}</button>
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div>{/^[\w-]{11}$/.test(v.id) ? <a href={`https://youtu.be/${v.id}`} target="_blank" rel="noreferrer" style={{ color: 'var(--text)' }}>{v.title}</a> : v.title}</div>
                  <TopicField value={v.topics.join(', ')} onSave={(t) => editTopics(v, t)} />
                </div>
                <span className="muted" style={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{fmtNum(v.views)} views{v.avgPctViewed != null ? ` · ${Math.round(v.avgPctViewed)}% watched` : ''}{v.ctr != null ? ` · ${v.ctr.toFixed(1)}% CTR` : ''}</span>
                <strong style={{ minWidth: 48, textAlign: 'right' }}>{fmtLift(v.lift)}</strong>
              </div>))}
          </section>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {confirmClear
              ? <><span style={{ fontSize: 13 }}>Remove all imported analytics?</span><button className="btn btn-rec" style={{ borderRadius: 8 }} onClick={clear}>Remove</button><button className="btn" onClick={() => setConfirmClear(false)}>Keep</button></>
              : <button className="btn" style={{ background: 'transparent' }} onClick={() => setConfirmClear(true)}>Clear analytics</button>}
          </div>
        </>)}
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="panel" style={{ padding: 16 }}><div className="muted" style={{ fontSize: 12 }}>{label}</div><div style={{ fontSize: 22, fontFamily: 'var(--font-head)', fontWeight: 600, marginTop: 4 }}>{value}</div></div>;
}

/** Horizontal bars, one series: label, bar, value. Each row is also its own data table line (title tooltip has the detail). */
function Bars({ title, note, rows, value = (g) => fmtLift(g.lift), width }: { title: string; note: string; rows: Group[]; value?: (g: Group) => string; width?: (g: Group, max: number) => number }) {
  const max = Math.max(...rows.map((g) => (width ? g.medianViews : g.lift)), 1e-9);
  const w = width ?? ((g: Group, m: number) => g.lift / m);
  return (
    <section className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h3 style={{ fontSize: 17 }}>{title}</h3><span className="muted" style={{ fontSize: 12 }}>{note}</span>
      {rows.slice(0, 10).map((g) => (
        <div key={g.name} title={`${g.name}: ${g.videos} videos · median ${fmtNum(g.medianViews)} views${g.avgPctViewed != null ? ` · ${Math.round(g.avgPctViewed)}% watched` : ''}${g.ctr != null ? ` · ${g.ctr.toFixed(1)}% CTR` : ''}`}
          style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 38%) 1fr auto', gap: 10, alignItems: 'center', fontSize: 13 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name} <span className="muted">· {g.videos}</span></span>
          <div style={{ height: 10, background: 'var(--panel-2)', borderRadius: 4 }}><div style={{ height: 10, width: `${Math.max(2, w(g, max) * 100)}%`, background: 'var(--accent)', borderRadius: '0 4px 4px 0' }} /></div>
          <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 40, textAlign: 'right' }}>{value(g)}</span>
        </div>))}
    </section>);
}

function TopicField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  return <input aria-label="Topics" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    style={{ background: 'transparent', border: 0, color: 'var(--muted)', fontSize: 12, padding: 0, width: '100%' }} />;
}
