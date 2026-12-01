import { NextResponse } from 'next/server';
import { canUseRoom, whoami } from '@/lib/auth';
import { PEERS, parseFeed, trendsFrom, type FeedVideo, type Trends } from '@/lib/trends';
import { searchPodcasts } from '@/lib/server/youtube';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Trending games and topics on other podcasts. GET ?format=short|long → Trends.
 * Peer podcasts' public YouTube feeds (cached 3 h), plus a YouTube search of all podcast uploads from the last 7 days
 * when the channel is connected (cached 6 h).
 */
const cache = new Map<string, { at: number; v: Trends }>();

export async function GET(req: Request) {
  const u = new URL(req.url); const room = u.searchParams.get('session') ?? '';
  if (!(await whoami(req)) && !(room && (await canUseRoom(req, room)))) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  const format = u.searchParams.get('format') === 'long' ? 'long' : 'short';
  const hit = cache.get(format); if (hit && Date.now() - hit.at < 3 * 3600_000) return NextResponse.json(hit.v);

  const sources: string[] = [];
  const feeds = await Promise.all(PEERS.map(async (p) => {
    const list = `${format === 'short' ? 'UUSH' : 'UULF'}${p.id.slice(2)}`;
    try {
      const r = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${list}`, { next: { revalidate: 10800 } });
      if (!r.ok) return [];
      sources.push(p.name); return parseFeed(await r.text(), format);
    } catch { return []; }
  }));
  let videos: FeedVideo[] = feeds.flat();
  try { const s = await searchPodcasts(format); if (s.length) { videos = [...videos, ...s.filter((x) => !videos.some((v) => v.id === x.id))]; sources.push('YouTube search: podcasts, last 7 days'); } } catch { /* not connected */ }
  const v: Trends = { ...trendsFrom(videos, format), sources, updatedAt: Date.now() };
  if (videos.length) cache.set(format, { at: Date.now(), v });
  return NextResponse.json(v);
}
