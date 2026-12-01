import { NextResponse } from 'next/server';
import { whoami } from '@/lib/auth';
import { connect, sync } from '@/lib/server/youtube';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Google sends the person back here after consent: store the channel link, run the first sync, back to /analytics. */
export async function GET(req: Request) {
  const u = new URL(req.url); const origin = u.origin;
  const back = (q: string) => { const r = NextResponse.redirect(`${origin}/analytics?${q}`); r.cookies.delete({ name: 'yt_state', path: '/api/analytics/youtube' }); return r; };
  const who = await whoami(req); if (!who) return NextResponse.redirect(`${origin}/enter?next=/analytics`);
  const state = (req.headers.get('cookie') ?? '').match(/(?:^|; )yt_state=([^;]+)/)?.[1];
  if (u.searchParams.get('error')) return back(`yt_error=${encodeURIComponent('Google sign-in was cancelled.')}`);
  if (!state || state !== u.searchParams.get('state')) return back(`yt_error=${encodeURIComponent('Sign-in expired. Try Connect YouTube again.')}`);
  try {
    await connect(u.searchParams.get('code') ?? '', origin, who);
    try { await sync(); } catch (e) { return back(`yt=connected&yt_error=${encodeURIComponent('Connected, but the first sync failed: ' + (e as Error).message)}`); }
    return back('yt=connected');
  } catch (e) { return back(`yt_error=${encodeURIComponent((e as Error).message)}`); }
}
