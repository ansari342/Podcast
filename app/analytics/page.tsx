'use client';
import { useEffect, useRef, useState } from 'react';
import { TopNav } from '@/components/TopNav';
import { analyze, fmtLift, fmtNum, videoUrl, videosFromCsv, type AnalyticsData, type Group, type Insights, type Moment, type VideoStat } from '@/lib/analytics';
import { recommend, type Rec, type Scored } from '@/lib/recommend';
import type { Trends } from '@/lib/trends';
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

  // Per tab: Shorts or VODs, recent uploads first.
  const [tab, setTab] = useState<'short' | 'long'>('short');
  const [period, setPeriod] = useState<90 | 0>(90);
  const [trends, setTrends] = useState<Record<string, Trends | null>>({});
  const [headlines, setHeadlines] = useState<string[]>([]);
  useEffect(() => { fetch('/api/topics').then((x) => x.json()).then((t: { news: { title: string }[] }) => setHeadlines(t.news.map((n) => n.title))).catch(() => {}); }, []);
  useEffect(() => { if (trends[tab] !== undefined) return; setTrends((t) => ({ ...t, [tab]: null }));
    fetch(`/api/trends?format=${tab}`).then((x) => x.json()).then((j: Trends) => setTrends((t) => ({ ...t, [tab]: j }))).catch(() => {}); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // ---- derived view for the selected tab and period ----
  const all = r?.data?.videos ?? [];
  const inTab = all.filter((v) => (tab === 'short' ? v.format === 'short' : v.format !== 'short'));
  const now = Date.now();
  const recent = period ? inTab.filter((v) => v.publishedAt && now - v.publishedAt < period * 864e5) : inTab;
  const usingAll = period > 0 && recent.length < 4; // too few recent uploads: fall back to everything
  const pool = usingAll ? inTab : recent;
  const view = pool.length ? analyze(pool) : null;
  const scored: Scored[] = (view?.top.length ? (() => { const base = median(pool.map((v) => v.views)) || 1; return pool.map((v) => ({ ...v, lift: v.views / base, ageDays: v.publishedAt ? (now - v.publishedAt) / 864e5 : undefined })); })() : []);
  const ranked = scored.filter((v) => (v.ageDays ?? 99) >= 2).sort((a, b) => b.lift - a.lift);
  const working = ranked.filter((v) => v.lift >= 1).slice(0, 3); const notWorking = ranked.filter((v) => v.lift < 1).slice(-3).reverse();
  const fresh = scored.filter((v) => (v.ageDays ?? 99) < 2);
  const recs: Rec[] = view ? recommend(scored, tab, trends[tab] ?? null, headlines, all) : [];
  const recKey = recs.map((x) => x.action).join('|');
  useEffect(() => { setPicked(new Set(recs.map((x) => x.action))); }, [recKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (s: string) => { const n = new Set(picked); if (n.has(s)) n.delete(s); else n.add(s); setPicked(n); };
  const anyMoments = all.some((v) => v.moments?.length);
  const tr = trends[tab];
  const label = tab === 'short' ? 'Shorts' : 'VODs';

  const [section, setSection] = useState<'overview' | 'videos' | 'trending' | 'data'>('overview');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'publishedAt', dir: -1 });
  const sum = (k: keyof VideoStat) => { const xs = pool.map((v) => v[k]).filter((x): x is number => typeof x === 'number'); return xs.length ? xs.reduce((a, x) => a + x, 0) : undefined; };
  // Averages over views (a video with more views counts more), like YouTube's own channel totals.
  const wavg = (k: keyof VideoStat) => { const xs = pool.filter((v) => typeof v[k] === 'number' && v.views > 0); const n = xs.reduce((a, v) => a + v.views, 0); return n ? xs.reduce((a, v) => a + (v[k] as number) * v.views, 0) / n : undefined; };
  const isShort = tab === 'short';
  const tiles: { label: string; value: string; sub: string }[] = view ? [
    { label: 'Views', value: fmtNum(sum('views') ?? 0), sub: `typical ${isShort ? 'Short' : 'VOD'}: ${fmtNum(median(pool.map((v) => v.views)))}` },
    { label: 'Watch time', value: hrs(sum('watchHours')), sub: wavg('avgViewSec') != null ? `avg ${mmss(wavg('avgViewSec')!)} per view` : 'needs YouTube or an export' },
    isShort
      ? { label: 'Stayed to watch', value: pctS(wavg('stayedPct')), sub: 'didn’t swipe away (from Studio export)' }
      : { label: 'Avg % watched', value: pctS(wavg('avgPctViewed')), sub: 'of each episode, on average' },
    isShort
      ? { label: 'Avg % viewed', value: pctS(wavg('avgPctViewed')), sub: 'over 100% means people loop it' }
      : { label: 'Subscribers', value: sum('subs') != null ? `+${fmtNum(sum('subs')!)}` : '—', sub: 'gained from these videos' },
  ] : [];
  const rows = [...scored].sort((a, b) => { const x = a[sort.key] as number | undefined, y = b[sort.key] as number | undefined; return ((x ?? -Infinity) > (y ?? -Infinity) ? 1 : (x ?? -Infinity) < (y ?? -Infinity) ? -1 : 0) * sort.dir; });
  const cols: { key: SortKey; label: string; show?: boolean; cell: (v: Scored) => string }[] = [
    { key: 'views', label: 'Views', cell: (v) => fmtNum(v.views) },
    { key: 'lift', label: 'vs typical', cell: (v) => ((v.ageDays ?? 99) < 2 ? 'new' : fmtLift(v.lift)) },
    { key: 'watchHours', label: 'Watch time', cell: (v) => hrs(v.watchHours) },
    { key: 'avgViewSec', label: 'Avg watched', cell: (v) => (v.avgViewSec != null ? mmss(v.avgViewSec) : '—') },
    { key: 'avgPctViewed', label: '% viewed', cell: (v) => pctS(v.avgPctViewed) },
    { key: 'stayedPct', label: '% stayed', cell: (v) => pctS(v.stayedPct) },
    { key: 'likes', label: 'Likes', cell: (v) => (v.likes != null ? fmtNum(v.likes) : '—') },
    { key: 'comments', label: 'Comments', cell: (v) => (v.comments != null ? fmtNum(v.comments) : '—') },
    { key: 'subs', label: 'Subs', cell: (v) => (v.subs != null ? `${v.subs > 0 ? '+' : ''}${fmtNum(v.subs)}` : '—') },
  ];
  for (const c of cols) if (c.key !== 'views' && c.key !== 'lift' && !pool.some((v) => typeof v[c.key as keyof VideoStat] === 'number')) c.show = false; // hide columns with no data
  const sortBy = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }));

  return (
    <>
      <TopNav current="analytics" />
      <main className="an">
        <header className="an-head">
          <div>
            <h1>Analytics</h1>
            <p className="muted">{r?.data ? `${all.length} uploads · ${r.youtube?.connected ? `synced ${ago(r.youtube.syncedAt)}` : `updated ${ago(r.data.updatedAt)}`}` : ' '}</p>
          </div>
          <div className="an-controls">
            <div className="seg" role="tablist" aria-label="Format">
              {(['short', 'long'] as const).map((f) => { const n = all.filter((v) => (f === 'short' ? v.format === 'short' : v.format !== 'short')).length;
                return <button key={f} role="tab" className="btn" aria-pressed={tab === f} onClick={() => setTab(f)}>{f === 'short' ? 'Shorts' : 'VODs'} <span className="muted">{n}</span></button>; })}
            </div>
            <div className="seg" aria-label="Period">
              <button className="btn" aria-pressed={period === 90} onClick={() => setPeriod(90)}>90 days</button>
              <button className="btn" aria-pressed={period === 0} onClick={() => setPeriod(0)}>All time</button>
            </div>
          </div>
        </header>

        <nav className="an-nav" aria-label="Sections">
          {([['overview', 'Overview'], ['videos', 'Videos'], ['trending', 'Trending'], ['data', 'Data']] as const).map(([k, l]) =>
            <button key={k} aria-current={section === k ? 'page' : undefined} onClick={() => setSection(k)}>{l}</button>)}
        </nav>

        {!r && <p className="muted">Loading…</p>}
        {r?.error && <p className="muted">{r.error}</p>}
        {r && !r.data?.videos.length && !r.error && section !== 'data' && <p className="muted">No channel data yet. Open <button className="an-link" onClick={() => setSection('data')}>Data</button> to connect YouTube or upload a Studio export.</p>}
        {r?.data && !pool.length && section !== 'data' && section !== 'trending' && <p className="muted">No {label} yet.</p>}
        {view && section !== 'data' && section !== 'trending' && (
          <p className="an-basis muted">{usingAll ? `All ${pool.length} ${label}` : `${pool.length} ${label} from the last ${period} days`}{usingAll && period ? ` (fewer than 4 were recent)` : ''}. “1.0×” means as many views as your typical {isShort ? 'Short' : 'VOD'}.</p>)}

        {view && section === 'overview' && (<>
          <div className="an-tiles">
            {tiles.map((t) => <div key={t.label} className="an-tile"><span className="muted">{t.label}</span><strong>{t.value}</strong><span className="muted">{t.sub}</span></div>)}
          </div>

          <section className="an-card">
            <div className="an-card-head">
              <h2>Do this next</h2>
              <button className="btn btn-primary" disabled={!picked.size} onClick={sendToAgenda}>Add {picked.size || ''} to this week’s agenda</button>
            </div>
            <ol className="an-recs">
              {recs.map((x) => (
                <li key={x.action}>
                  <input type="checkbox" aria-label="Add to agenda" checked={picked.has(x.action)} onChange={() => toggle(x.action)} />
                  <div>
                    <span className={`an-kind k-${x.kind}`}>{KIND[x.kind]}</span>
                    <strong>{x.action}</strong>
                    <p className="muted">{x.why}</p>
                    {x.refs.length > 0 && <p className="an-refs">{x.refs.map((f, i) => f.url ? <a key={i} href={f.url} target="_blank" rel="noreferrer">{f.title} ↗</a> : <span key={i}>{f.title}</span>)}</p>}
                  </div>
                </li>))}
              {!recs.length && <li className="muted">Not enough recent {label} to suggest anything yet.</li>}
            </ol>
            {sent && <p style={{ fontSize: 13, margin: 0, color: sent.startsWith('Added') ? 'var(--good)' : 'var(--warn)' }}>{sent}</p>}
          </section>

          <div className="an-two">
            <VideoList title="Working" tone="good" list={working} tab={tab} />
            <VideoList title="Not working" tone="bad" list={notWorking} tab={tab} />
          </div>
          {fresh.length > 0 && <p className="muted an-note">Too new to judge: {fresh.map((v) => `“${v.title.replace(/#\w+/g, '').trim()}”`).join(', ')}.</p>}
          {!anyMoments && <p className="muted an-note">Timestamps for where people rewatch or leave appear once YouTube is connected.</p>}
        </>)}

        {view && section === 'videos' && (<>
          <section className="an-card">
            <div className="an-card-head"><h2>Every {isShort ? 'Short' : 'VOD'}</h2><span className="muted" style={{ fontSize: 12 }}>Tap a column to sort</span></div>
            <div className="an-scroll">
              <table className="an-grid">
                <thead><tr>
                  <th><button onClick={() => sortBy('publishedAt')}>Video{sort.key === 'publishedAt' ? (sort.dir < 0 ? ' ↓' : ' ↑') : ''}</button></th>
                  {cols.filter((c) => c.show !== false).map((c) => <th key={c.key}><button onClick={() => sortBy(c.key)}>{c.label}{sort.key === c.key ? (sort.dir < 0 ? ' ↓' : ' ↑') : ''}</button></th>)}
                </tr></thead>
                <tbody>
                  {rows.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <a className="an-cellvid" href={videoUrl(v)} target="_blank" rel="noreferrer">
                          {/^[\w-]{11}$/.test(v.id) ? <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy" /> : <span className="an-noimg" />}
                          <span><strong>{v.title.replace(/#\w+/g, '').trim()}</strong><span className="muted">{v.publishedAt ? new Date(v.publishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'}{v.durationSec ? ` · ${mmss(v.durationSec)}` : ''}</span></span>
                        </a>
                        {v.moments?.length ? <div className="an-moments">{v.moments.map((m) => <a key={m.t + m.kind} className={`an-mom m-${m.kind}`} href={videoUrl(v, m.t || 1)} target="_blank" rel="noreferrer">{MOMENT[m.kind]} {mmss(m.t)}</a>)}</div> : null}
                      </td>
                      {cols.filter((c) => c.show !== false).map((c) => <td key={c.key} className={`an-num${c.key === 'lift' && (v.ageDays ?? 99) >= 2 ? (v.lift >= 1 ? ' up' : ' down') : ''}`}>{c.cell(v)}</td>)}
                    </tr>))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="an-card">
            <div className="an-card-head"><h2>By topic</h2></div>
            <Bars note="Views vs your typical upload" rows={view.topics.filter((t) => t.name !== 'Other')} />
          </section>
        </>)}

        {section === 'trending' && (
          <section className="an-card">
            <div className="an-card-head"><h2>Trending on other podcasts</h2><span className="muted" style={{ fontSize: 12 }}>{tr ? `${tr.videos} ${label} from the last ${tr.windowDays} days, by views per day` : 'Loading…'}</span></div>
            {tr && (<div className="an-trend">
              <div>
                <h3>Games and formats</h3>
                {tr.games.slice(0, 6).map((g) => <TrendRow key={g.name} name={g.name} sub={`${g.channels} show${g.channels > 1 ? 's' : ''} · ${g.videos} videos`} perDay={g.viewsPerDay} href={g.examples[0]?.url} />)}
                {!tr.games.length && <p className="muted">No games in recent titles.</p>}
                <h3>Topics and names</h3>
                {[...tr.people.slice(0, 3), ...tr.topics.slice(0, 4)].map((g) => <TrendRow key={g.name} name={g.name} sub={`${g.channels} show${g.channels > 1 ? 's' : ''} · ${g.videos} videos`} perDay={g.viewsPerDay} href={g.examples[0]?.url} />)}
              </div>
              <div>
                <h3>Hottest {label} right now</h3>
                {tr.top.slice(0, 6).map((v) => (
                  <a key={v.id} className="an-vid" href={v.url} target="_blank" rel="noreferrer">
                    <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy" />
                    <span><strong>{v.title}</strong><span className="muted">{v.channel} · {fmtNum(v.perDay)}/day · {ago(v.publishedAt)}</span></span>
                  </a>))}
              </div>
            </div>)}
            {tr && <p className="muted an-note" style={{ margin: 0 }}>Sources: {tr.sources.join(', ') || 'none reachable right now'}.</p>}
          </section>)}

        {section === 'data' && (
        <section className="an-card">
          <div className="an-row" style={{ borderTop: 0, paddingTop: 0 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <strong>{r?.youtube?.connected ? `YouTube: ${r.youtube.channelTitle}` : 'Connect YouTube'}</strong>
              <p className="muted">{r?.youtube?.connected
                ? `Connected by ${r.youtube.connectedBy} · ${r.youtube.syncedAt ? `synced ${ago(r.youtube.syncedAt)}` : 'not synced yet'} · refreshes every 6 hours`
                : 'Read-only access to views, watch time, likes, subscribers and retention (needed for timestamps).'}</p>
            </div>
            {r?.youtube?.connected
              ? <><button className="btn btn-primary" disabled={yt.busy} onClick={syncNow}>{yt.busy ? 'Syncing…' : 'Sync now'}</button>
                {confirmUnlink ? <><button className="btn btn-rec" style={{ borderRadius: 8 }} onClick={disconnect}>Disconnect</button><button className="btn" onClick={() => setConfirmUnlink(false)}>Keep</button></>
                  : <button className="btn" style={{ background: 'transparent' }} onClick={() => setConfirmUnlink(true)}>Disconnect</button>}</>
              : <a className="btn btn-primary" href="/api/analytics/youtube/connect">Connect YouTube</a>}
          </div>
          {r?.youtube && !r.youtube.configured && !r.youtube.connected && <p className="an-warn">Google sign-in isn’t set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel).</p>}
          {r?.youtube?.lastError && !yt.err && <p className="an-warn">Last sync failed: {r.youtube.lastError}</p>}
          {yt.msg && <p style={{ color: 'var(--good)' }}>{yt.msg}</p>}
          {yt.err && <p className="an-warn">{yt.err}</p>}

          <div className="an-row" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void upload(e.dataTransfer.files); }} style={{ outline: drag ? '1px dashed var(--accent)' : undefined }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <strong>Studio export</strong>
              <p className="muted">YouTube Studio → Analytics → Advanced mode → Lifetime → Export → CSV. Drop the .zip here. The only source of “stayed to watch”, impressions and click-through rate.</p>
            </div>
            <input ref={file} type="file" accept=".csv,.zip,text/csv,application/zip" multiple hidden onChange={(e) => e.target.files && upload(e.target.files)} />
            <button className="btn" disabled={busy || r?.storage === false} onClick={() => file.current?.click()}>{busy ? 'Reading…' : 'Upload export'}</button>
          </div>
          {msg && <p style={{ color: msg.startsWith('Imported') ? 'var(--good)' : 'var(--warn)' }}>{msg}</p>}

          {inTab.length > 0 && (<>
            <h3 style={{ marginTop: 8 }}>Fix topics and formats ({label})</h3>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>Edit a topic (comma-separated) or tap the format to move a video between Shorts and VODs.</p>
            <div className="an-table">
              {[...inTab].sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).map((v) => (
                <div key={v.id} className="an-tr">
                  <button className="pill" title="Switch Short / Long / Live" style={{ border: 0, cursor: 'pointer' }} onClick={() => setFormat(v, v.format === 'short' ? 'long' : v.format === 'long' ? 'live' : 'short')}>{v.format === 'short' ? 'SHORT' : v.format === 'live' ? 'LIVE' : 'VOD'}</button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="an-ellipsis">{v.title}</div>
                    <TopicField value={v.topics.join(', ')} onSave={(t) => editTopics(v, t)} />
                  </div>
                </div>))}
            </div>
          </>)}
          <div className="an-row">
            {confirmClear
              ? <><span style={{ fontSize: 13 }}>Remove all imported analytics?</span><button className="btn btn-rec" style={{ borderRadius: 8 }} onClick={clear}>Remove</button><button className="btn" onClick={() => setConfirmClear(false)}>Keep</button></>
              : <button className="btn" style={{ background: 'transparent' }} onClick={() => setConfirmClear(true)}>Clear analytics</button>}
          </div>
        </section>)}
      </main>
    </>
  );
}

type SortKey = 'publishedAt' | 'views' | 'lift' | 'watchHours' | 'avgViewSec' | 'avgPctViewed' | 'stayedPct' | 'likes' | 'comments' | 'subs';
const hrs = (h?: number) => (h == null ? '—' : h >= 10 ? `${fmtNum(Math.round(h))} h` : h >= 1 ? `${h.toFixed(1)} h` : `${Math.round(h * 60)} min`);
const pctS = (x?: number) => (x == null ? '—' : `${Math.round(x)}%`);
const KIND: Record<Rec['kind'], string> = { game: 'Replay', story: 'Segment', topic: 'Topic', trend: 'Trending', craft: 'Edit' };
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function ago(t?: number) {
  if (!t) return '—'; const d = (Date.now() - t) / 864e5;
  return d < 1 / 24 ? 'just now' : d < 1 ? `${Math.round(d * 24)} h ago` : d < 30 ? `${Math.round(d)} d ago` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined });
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const MOMENT: Record<Moment['kind'], string> = { spike: '▲', strong: '▲', drop: '▼', weak: '▼' };

function VideoList({ title, tone, list, tab }: { title: string; tone: 'good' | 'bad'; list: Scored[]; tab: 'short' | 'long' }) {
  return (
    <section className="an-card">
      <div className="an-card-head"><h2><span className={`dot-${tone}`} /> {title}</h2></div>
      {list.map((v) => (
        <div key={v.id} className="an-vrow">
          <a className="an-vid" href={videoUrl(v)} target="_blank" rel="noreferrer">
            {/^[\w-]{11}$/.test(v.id) ? <img src={`https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy" /> : <span className="an-noimg" />}
            <span>
              <strong>{v.title.replace(/#\w+/g, '').trim()}</strong>
              <span className="muted">{fmtNum(v.views)} views · <b className={tone === 'good' ? 'up' : 'down'}>{fmtLift(v.lift)}</b>
                {tab === 'short' && v.stayedPct != null ? ` · ${Math.round(v.stayedPct)}% stayed` : ''}{tab === 'long' && v.avgPctViewed != null ? ` · ${Math.round(v.avgPctViewed)}% watched` : ''}{v.watchHours != null ? ` · ${hrs(v.watchHours)} watch time` : ''}{v.ageDays != null ? ` · ${Math.round(v.ageDays)} d old` : ''}</span>
            </span>
          </a>
          {v.moments?.length ? <div className="an-moments">{v.moments.map((m) => <a key={m.t + m.kind} className={`an-mom m-${m.kind}`} href={videoUrl(v, m.t || 1)} target="_blank" rel="noreferrer">{MOMENT[m.kind]} {mmss(m.t)} {m.label}</a>)}</div> : null}
        </div>))}
      {!list.length && <p className="muted">Not enough uploads yet.</p>}
    </section>);
}

function TrendRow({ name, sub, perDay, href }: { name: string; sub: string; perDay: number; href?: string }) {
  return (
    <a className="an-trow" href={href} target="_blank" rel="noreferrer">
      <span><strong>{name}</strong><span className="muted"> · {sub}</span></span>
      <span className="an-num">{fmtNum(perDay)}/day</span>
    </a>);
}

/** Horizontal bars, one series: label, bar, value (hover for detail). */
function Bars({ note, rows }: { note: string; rows: Group[] }) {
  const max = Math.max(...rows.map((g) => g.lift), 1e-9);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="muted" style={{ fontSize: 12 }}>{note}</span>
      {rows.slice(0, 8).map((g) => (
        <div key={g.name} title={`${g.name}: ${g.videos} videos · median ${fmtNum(g.medianViews)} views`} className="an-bar">
          <span className="an-ellipsis">{g.name} <span className="muted">· {g.videos}</span></span>
          <div><div style={{ width: `${Math.max(2, (g.lift / max) * 100)}%`, background: g.lift >= 1 ? 'var(--accent)' : 'var(--muted)' }} /></div>
          <span className="an-num">{fmtLift(g.lift)}</span>
        </div>))}
      {!rows.length && <p className="muted">No topics yet.</p>}
    </div>);
}

function TopicField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  return <input aria-label="Topics" className="an-topics" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />;
}
