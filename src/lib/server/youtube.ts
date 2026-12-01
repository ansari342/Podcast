import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { s3 } from '@/lib/server/s3';
import { mergeVideos, tagTopics, type AnalyticsData, type Format, type VideoStat } from '@/lib/analytics';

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
