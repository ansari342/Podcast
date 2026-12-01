import { NextResponse } from 'next/server';
import { whoami } from '@/lib/auth';
import { SCOPES, redirectUri, ytConfigured } from '@/lib/server/youtube';

export const dynamic = 'force-dynamic';

/** "Connect YouTube": send whoever's signed in to Google's consent screen for the channel (read-only analytics). */
export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  if (!(await whoami(req))) return NextResponse.redirect(`${origin}/enter?next=/analytics`);
  if (!ytConfigured()) return NextResponse.redirect(`${origin}/analytics?yt_error=${encodeURIComponent('Google sign-in isn’t set up yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).')}`);
  const state = crypto.randomUUID();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(origin), response_type: 'code', scope: SCOPES,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state }).toString();
  const res = NextResponse.redirect(url.toString());
  res.cookies.set('yt_state', state, { httpOnly: true, secure: origin.startsWith('https'), sameSite: 'lax', path: '/api/analytics/youtube', maxAge: 600 });
  return res;
}
