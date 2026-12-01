import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { s3 } from '@/lib/server/s3';
import { mergeVideos, normTitle, tagTopics, type Moment, type AnalyticsData, type Format, type VideoStat } from '@/lib/analytics';

/**
 * YouTube Analytics API (C4). One Google sign-in for the channel; we keep only the refresh token, encrypted with AUTH_SECRET,
 * in the bucket (`analytics/youtube.json`). Sync = Data API (titles, publish dates, durations) + Analytics API (per-video
 * views, watch time, retention, subs, likes, comments, shares) → the same `VideoStat` rows the CSV upload makes.
 * Impressions and click-through rate aren't in the API; they still come from the Studio CSV and are kept on merge.
 * Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (OAuth client, type Web application).
 */
export const SCOPES = 'https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly';
const TOKEN_KEY = 'analytics/youtube.json';
export const DATA_KEY = 'analytics/videos.json';
export const ytConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const redirectUri = (origin: string) => `${origin}/api/analytics/youtube/callback`;

const enc = new TextEncoder();
const key = async () => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('yt:' + (process.env.AUTH_SECRET || 'dev-secret'))), 'AES-GCM', false, ['encrypt', 'decrypt']);
const toB64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
async function seal(text: string) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), enc.encode(text))); return `${toB64(iv)}.${toB64(ct)}`; }
async function open(s: string) { const [iv, ct] = s.split('.').map((x) => new Uint8Array(Buffer.from(x, 'base64'))); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await key(), ct)); }

export type YtLink = { channelId: string; channelTitle: string; connectedBy: string; connectedAt: number; syncedAt?: number; lastError?: string; refresh: string };

/** True only for a confirmed missing object. */
export const isMissing = (e: unknown) => { const x = e as { name?: string; $metadata?: { httpStatusCode?: number } }; return x?.name === 'NoSuchKey' || x?.$metadata?.httpStatusCode === 404; };
async function getJson<T>(k: string): Promise<T | null> {
  const c = s3(); if (!c) return null;
  try { const r = await c.client.send(new GetObjectCommand({ Bucket: c.bucket, Key: k })); return JSON.parse(await r.Body!.transformToString()); }
  catch (e) { if (isMissing(e)) return null; throw e; } // a failed read must never look like "empty" and get overwritten
}
async function putJson(k: string, v: unknown) { const c = s3()!; await c.client.send(new PutObjectCommand({ Bucket: c.bucket, Key: k, Body: JSON.stringify(v), ContentType: 'application/json' })); }
export const loadLink = () => getJson<YtLink>(TOKEN_KEY);
export const loadData = () => getJson<AnalyticsData>(DATA_KEY);
export const saveData = (d: AnalyticsData) => putJson(DATA_KEY, d);
export async function unlink() { const c = s3(); if (c) await c.client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: TOKEN_KEY })); }
/** What the page may see: never the token. */
export const linkStatus = (l: YtLink | null) => ({ configured: ytConfigured(), connected: !!l, channelTitle: l?.channelTitle, connectedBy: l?.connectedBy, syncedAt: l?.syncedAt, lastError: l?.lastError });

async function token(body: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.error || `Google sign-in failed (${r.status})`);
  return j as { access_token: string; refresh_token?: string };
}
async function api<T>(url: string, access: string): Promise<T> {
  const r = await fetch(url, { headers: { authorization: `Bearer ${access}` }, cache: 'no-store' });
  const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || `YouTube API error ${r.status}`);
  return j as T;
}

/** OAuth callback: swap the code for tokens, find the channel, store the encrypted refresh token. */
export async function connect(code: string, origin: string, who: string) {
  const t = await token({ code, grant_type: 'authorization_code', redirect_uri: redirectUri(origin) });
  if (!t.refresh_token) throw new Error('Google didn’t return a refresh token. Remove the app’s access at myaccount.google.com/permissions and connect again.');
  const ch = await api<{ items?: { id: string; snippet: { title: string } }[] }>('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', t.access_token);
  const c = ch.items?.[0]; if (!c) throw new Error('That Google account has no YouTube channel. Pick the channel’s account (or its Brand Account) when signing in.');
  const link: YtLink = { channelId: c.id, channelTitle: c.snippet.title, connectedBy: who, connectedAt: Date.now(), refresh: await seal(t.refresh_token) };
  await putJson(TOKEN_KEY, link);
  return link;
}

const isoSecs = (d: string) => { const m = d.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return m ? (+(m[1] ?? 0)) * 86400 + (+(m[2] ?? 0)) * 3600 + (+(m[3] ?? 0)) * 60 + (+(m[4] ?? 0)) : undefined; };

let running: Promise<AnalyticsData> | null = null;
/** Pull every upload's lifetime numbers and merge them into analytics/videos.json. One sync at a time per instance. */
export function sync(): Promise<AnalyticsData> {
  running ??= doSync().finally(() => { running = null; });
  return running;
}
async function doSync(): Promise<AnalyticsData> {
  const link = await loadLink(); if (!link) throw new Error('YouTube isn’t connected.');
  try {
    const { access_token: at } = await token({ refresh_token: await open(link.refresh), grant_type: 'refresh_token' });
    // 1. Uploads (Data API): titles, dates, durations.
    const ch = await api<{ items: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(`https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=${link.channelId}`, at);
    const uploads = ch.items[0].contentDetails.relatedPlaylists.uploads;
    const ids: string[] = []; let page = '';
    do {
      const pl = await api<{ items: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId=${uploads}${page ? `&pageToken=${page}` : ''}`, at);
      ids.push(...pl.items.map((i) => i.contentDetails.videoId)); page = pl.nextPageToken ?? '';
    } while (page && ids.length < 2000);
    const meta = new Map<string, { title: string; publishedAt: number; durationSec?: number; live: boolean }>();
    for (let i = 0; i < ids.length; i += 50) {
      const vs = await api<{ items: { id: string; snippet: { title: string; publishedAt: string; liveBroadcastContent: string }; contentDetails: { duration: string }; liveStreamingDetails?: unknown }[] }>(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,liveStreamingDetails&id=${ids.slice(i, i + 50).join(',')}`, at);
      for (const v of vs.items) meta.set(v.id, { title: v.snippet.title, publishedAt: Date.parse(v.snippet.publishedAt), durationSec: isoSecs(v.contentDetails.duration), live: !!v.liveStreamingDetails });
    }
    // 2. Lifetime numbers per video (Analytics API). Shorts vs long form from creatorContentType when available.
    const end = new Date().toISOString().slice(0, 10);
    const q = (dims: string, metrics: string, start = 0) => api<{ columnHeaders: { name: string }[]; rows?: (string | number)[][] }>(
      `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=2005-01-01&endDate=${end}&dimensions=${dims}&metrics=${metrics}&sort=-views&maxResults=200${start ? `&startIndex=${start}` : ''}`, at);
    const metrics = 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares';
    const rows: Record<string, string | number>[] = [];
    for (let start = 1; start < 2000; start += 200) {
      let r; try { r = await q('video', metrics, start); } catch (e) { if (start === 1) throw e; break; }
      const names = r.columnHeaders.map((h) => h.name);
      for (const row of r.rows ?? []) rows.push(Object.fromEntries(row.map((x, i) => [names[i], x])));
      if ((r.rows?.length ?? 0) < 200) break;
    }
    const kind = new Map<string, string>();
    try { const r = await q('video,creatorContentType', 'views'); for (const row of r.rows ?? []) kind.set(String(row[0]), String(row[1])); } catch { /* older channels/API: fall back to duration */ }
    const videos: VideoStat[] = rows.map((r) => {
      const id = String(r.video); const m = meta.get(id); const title = m?.title ?? id; const k = kind.get(id) ?? '';
      const format: Format = k === 'SHORTS' ? 'short' : k === 'LIVE_STREAM' || m?.live ? 'live' : k ? 'long' : (m?.durationSec ?? 999) <= 180 ? 'short' : 'long';
      const n = (x: unknown) => (x == null ? undefined : Number(x));
      return { id, title, publishedAt: m?.publishedAt, durationSec: m?.durationSec, format, views: Number(r.views) || 0,
        watchHours: (n(r.estimatedMinutesWatched) ?? 0) / 60, avgViewSec: n(r.averageViewDuration), avgPctViewed: n(r.averageViewPercentage),
        subs: (n(r.subscribersGained) ?? 0) - (n(r.subscribersLost) ?? 0), likes: n(r.likes), comments: n(r.comments), shares: n(r.shares), topics: tagTopics(title) };
    });
    // 3. Retention curves for the 30 newest uploads → moments to link to (spikes, strong stretches, drop-offs).
    const newest = [...videos].sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, 30);
    await Promise.all(newest.map(async (v) => {
      try {
        const r = await api<{ rows?: number[][] }>(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=2005-01-01&endDate=${end}&dimensions=elapsedVideoTimeRatio&metrics=audienceWatchRatio,relativeRetentionPerformance&filters=video==${v.id}`, at);
        if (r.rows?.length && v.durationSec) v.moments = momentsFrom(r.rows.map(([x, w, rel]) => ({ x: Number(x), w: Number(w), rel: Number(rel) })), v.durationSec);
      } catch { /* too few views for a curve */ }
    }));
    const cur = (await loadData()) ?? { videos: [], updatedAt: 0, source: 'api' as const };
    const data: AnalyticsData = { videos: mergeVideos(cur.videos, videos, { replace: true }) /* lifetime snapshot; CSV-only fields carry over */, updatedAt: Date.now(), source: 'api', from: `YouTube · ${link.channelTitle}` };
    await saveData(data);
    await putJson(TOKEN_KEY, { ...link, syncedAt: Date.now(), lastError: undefined });
    return data;
  } catch (e) {
    await putJson(TOKEN_KEY, { ...link, lastError: (e as Error).message.slice(0, 300) });
    throw e;
  }
}

/**
 * Retention curve (100 points: share of the video elapsed → share of viewers still watching, and performance vs similar
 * videos 0–1) → up to 4 moments: the biggest rewatch spike, the strongest and weakest stretch vs similar videos,
 * and the steepest drop-off after the intro.
 */
export function momentsFrom(pts: { x: number; w: number; rel: number }[], dur: number): Moment[] {
  if (pts.length < 10) return [];
  const at = (x: number) => Math.round(x * dur);
  const out: Moment[] = [];
  let spike = { d: 0, x: 0 }, drop = { d: 0, x: 0 };
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i].w - pts[i - 1].w;
    if (d > spike.d) spike = { d, x: pts[i].x };
    if (pts[i].x > 0.05 && d < drop.d) drop = { d, x: pts[i - 1].x };
  }
  if (spike.d > 0.02) out.push({ t: at(spike.x), kind: 'spike', label: 'People rewatch this' });
  // 5-point windows of relative performance
  const win = pts.map((_, i) => ({ x: pts[i].x, r: pts.slice(i, i + 5).reduce((a, p) => a + p.rel, 0) / Math.min(5, pts.length - i) })).slice(2, -5);
  const best = win.reduce((a, b) => (b.r > a.r ? b : a), win[0]); const worst = win.reduce((a, b) => (b.r < a.r ? b : a), win[0]);
  if (best && best.r >= 0.6) out.push({ t: at(best.x), kind: 'strong', label: 'Holds viewers better than similar videos' });
  if (drop.d < -0.03) out.push({ t: at(drop.x), kind: 'drop', label: `${Math.round(-drop.d * 100)}% of viewers leave here` });
  if (worst && worst.r <= 0.4 && Math.abs(worst.x - drop.x) > 0.05) out.push({ t: at(worst.x), kind: 'weak', label: 'Weaker than similar videos' });
  return out.sort((a, b) => a.t - b.t);
}

/** YouTube search across all podcasts, last 7 days, most viewed (needs the connected channel's token). */
export async function searchPodcasts(format: 'short' | 'long') {
  const link = await loadLink(); if (!link || !ytConfigured()) return [];
  const { access_token: at } = await token({ refresh_token: await open(link.refresh), grant_type: 'refresh_token' });
  const after = new Date(Date.now() - 7 * 864e5).toISOString();
  const s = await api<{ items: { id: { videoId: string }; snippet: { title: string; channelTitle: string; publishedAt: string } }[] }>(
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=podcast&order=viewCount&maxResults=50&relevanceLanguage=en&regionCode=US&publishedAfter=${after}&videoDuration=${format === 'short' ? 'short' : 'long'}`, at);
  const ids = s.items.map((i) => i.id.videoId);
  const st = ids.length ? await api<{ items: { id: string; statistics: { viewCount?: string } }[] }>(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids.join(',')}`, at) : { items: [] };
  const views = new Map(st.items.map((v) => [v.id, Number(v.statistics.viewCount ?? 0)]));
  return s.items.map((i) => ({ id: i.id.videoId, title: i.snippet.title.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"'), channel: i.snippet.channelTitle, publishedAt: Date.parse(i.snippet.publishedAt),
    views: views.get(i.id.videoId) ?? 0, format, url: format === 'short' ? `https://www.youtube.com/shorts/${i.id.videoId}` : `https://www.youtube.com/watch?v=${i.id.videoId}` }));
}

/**
 * Fills in real video ids, publish dates and current views for rows that came from a CSV (which has neither ids nor
 * dates when exported without them), by matching titles against the channel's public feeds. No sign-in needed.
 */
export async function fetchOwnFeeds(channelId: string) {
  const { parseFeed } = await import('@/lib/trends');
  return Promise.all((['short', 'long'] as const).map(async (f) => {
    try { const r = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${f === 'short' ? 'UUSH' : 'UULF'}${channelId.slice(2)}`, { cache: 'no-store' }); return r.ok ? parseFeed(await r.text(), f) : []; } catch { return []; }
  }));
}
/** Pure: applies already-fetched feeds to a video list. */
export function applyFeeds(videos: import('@/lib/analytics').VideoStat[], feeds: import('@/lib/trends').FeedVideo[][]) {
  const byTitle = new Map(feeds.flat().map((f) => [normTitle(f.title), f]));
  let changed = false;
  const out = videos.map((v) => {
    const f = byTitle.get(normTitle(v.title)); if (!f) return v;
    const next = { ...v };
    if (!/^[\w-]{11}$/.test(v.id)) { next.id = f.id; changed = true; }
    if (!v.publishedAt) { next.publishedAt = f.publishedAt; changed = true; }
    if (f.desc && v.desc !== f.desc) { next.desc = f.desc; changed = true; }
    if (!v.formatEdited && v.format !== f.format && !(v.format === 'live' && f.format === 'long')) { next.format = f.format; changed = true; }
    return next;
  });
  // New uploads not in the stored data yet (views only, until the next export/sync).
  for (const f of feeds.flat()) if (!out.some((v) => v.id === f.id || normTitle(v.title) === normTitle(f.title))) { out.push({ id: f.id, title: f.title, publishedAt: f.publishedAt, format: f.format, views: f.views, desc: f.desc, topics: tagTopics(f.title) }); changed = true; }
  return { videos: out, changed };
}
