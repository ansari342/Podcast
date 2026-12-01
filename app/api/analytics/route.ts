import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { NextResponse } from 'next/server';
import { canUseRoom, whoami } from '@/lib/auth';
import { s3 } from '@/lib/server/s3';
import { analyze, mergeVideos, type AnalyticsData, type VideoStat } from '@/lib/analytics';

export const dynamic = 'force-dynamic';

/**
 * Channel analytics (C2, C4). The Analytics page parses the YouTube Studio export in the browser and POSTs the rows here;
 * we merge them into `analytics/videos.json` (per video id, newest numbers win, hand-edited topics kept).
 * GET (signed in, or in a room) → { data, insights } — reusable by anything that wants channel performance.
 * POST { videos } merges · POST { topics: { [id]: string[] } } edits tags · DELETE clears. Signed-in only.
 */
const KEY = 'analytics/videos.json';

async function load(): Promise<AnalyticsData | null> {
  const c = s3(); if (!c) return null;
  try { const r = await c.client.send(new GetObjectCommand({ Bucket: c.bucket, Key: KEY })); return JSON.parse(await r.Body!.transformToString()); }
  catch { return null; }
}
async function save(d: AnalyticsData) {
  const c = s3()!; await c.client.send(new PutObjectCommand({ Bucket: c.bucket, Key: KEY, Body: JSON.stringify(d), ContentType: 'application/json' }));
}
const reply = (data: AnalyticsData | null) => NextResponse.json({ data, insights: data?.videos.length ? analyze(data.videos) : null });

export async function GET(req: Request) {
  const room = new URL(req.url).searchParams.get('session') ?? '';
  if (!(await whoami(req)) && !(room && (await canUseRoom(req, room)))) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  if (!s3()) return NextResponse.json({ data: null, insights: null, storage: false });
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
  const b = await req.json().catch(() => ({})) as { videos?: VideoStat[]; topics?: Record<string, string[]>; from?: string };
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
  await c.client.send(new DeleteObjectCommand({ Bucket: c.bucket, Key: KEY }));
  return NextResponse.json({ ok: true });
}
