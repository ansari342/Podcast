import { after, NextResponse } from 'next/server';
import { canUseRoom, whoami } from '@/lib/auth';
import { s3 } from '@/lib/server/s3';
import { analyze, mergeVideos, type AnalyticsData, type VideoStat } from '@/lib/analytics';
import { DATA_KEY, linkStatus, loadData as load, loadLink, saveData as save, sync, unlink } from '@/lib/server/youtube';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Channel analytics (C2, C4). Two sources, merged per video into `analytics/videos.json` (newest numbers win, hand-edited
 * topics kept): the YouTube Analytics API (Connect YouTube; synced when the data is over 6 hours old) and the Studio CSV
 * export, parsed in the browser (the only source of impressions and click-through rate).
 * GET (signed in, or in a room) → { data, insights, youtube } — reusable by anything that wants channel performance.
 * POST { videos } merges · { topics: { [id]: string[] } } edits tags · { sync: true } syncs YouTube now.
 * DELETE clears the data · DELETE ?youtube=1 disconnects the channel. Signed-in only.
 */
const STALE = 6 * 3600_000;
const reply = async (data: AnalyticsData | null) => NextResponse.json({ data, insights: data?.videos.length ? analyze(data.videos) : null, youtube: linkStatus(await loadLink()) });

export async function GET(req: Request) {
  const room = new URL(req.url).searchParams.get('session') ?? '';
  if (!(await whoami(req)) && !(room && (await canUseRoom(req, room)))) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  if (!s3()) return NextResponse.json({ data: null, insights: null, storage: false });
  const link = await loadLink();
  if (link && Date.now() - (link.syncedAt ?? 0) > STALE) after(() => sync().catch((e) => console.warn('YouTube sync failed:', (e as Error).message)));
  return reply(await load());
}

const clean = (v: VideoStat): VideoStat | null => {
  if (!v || typeof v.title !== 'string' || typeof v.id !== 'string' || !Number.isFinite(v.views)) return null;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
  return { id: v.id.slice(0, 80), title: v.title.slice(0, 200), format: v.format === 'short' || v.format === 'live' ? v.format : 'long', views: v.views,
    publishedAt: n(v.publishedAt), durationSec: n(v.durationSec), watchHours: n(v.watchHours), avgViewSec: n(v.avgViewSec), avgPctViewed: n(v.avgPctViewed),
    impressions: n(v.impressions), ctr: n(v.ctr), subs: n(v.subs), likes: n(v.likes), comments: n(v.comments), shares: n(v.shares), stayedPct: n(v.stayedPct),
    topics: Array.isArray(v.topics) ? v.topics.map(String).slice(0, 8) : ['Other'] };
};

export async function POST(req: Request) {
  if (!(await whoami(req))) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  if (!s3()) return NextResponse.json({ error: 'Storage isn’t set up yet.' }, { status: 501 });
  const b = await req.json().catch(() => ({})) as { videos?: VideoStat[]; topics?: Record<string, string[]>; from?: string; sync?: boolean };
  if (b.sync) { try { return reply(await sync()); } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 502 }); } }
  const cur: AnalyticsData = (await load()) ?? { videos: [], updatedAt: 0, source: 'csv' };
  if (Array.isArray(b.videos)) {
    const incoming = b.videos.slice(0, 5000).map(clean).filter((x): x is VideoStat => !!x);
    if (!incoming.length) return NextResponse.json({ error: 'No videos in that upload.' }, { status: 400 });
    cur.videos = mergeVideos(cur.videos, incoming); cur.updatedAt = Date.now(); cur.source = 'csv'; cur.from = String(b.from ?? '').slice(0, 120);
  } else if (b.topics && typeof b.topics === 'object') {
    cur.videos = cur.videos.map((v) => (b.topics![v.id] ? { ...v, topics: b.topics![v.id].map((t) => String(t).trim()).filter(Boolean).slice(0, 8), topicsEdited: true } : v));
  } else return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });
  await save(cur);
  return reply(cur);
}

export async function DELETE(req: Request) {
  if (!(await whoami(req))) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const c = s3(); if (!c) return NextResponse.json({ ok: true });
  if (new URL(req.url).searchParams.get('youtube')) await unlink();
  else await c.client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: DATA_KEY }));
  return NextResponse.json({ ok: true });
}
