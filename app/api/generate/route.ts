import { NextResponse } from 'next/server';
import { getVercelOidcToken } from '@vercel/oidc';

/**
 * "Build your own" for the Auction draft and $15 (G17, G28): the host types a theme and this writes the options.
 * Uses Vercel AI Gateway — on Vercel it signs in with the deployment's OIDC token, so no key is needed
 * (AI_GATEWAY_API_KEY overrides, e.g. for local dev). The host can edit everything before playing.
 *   POST { kind: 'auction', theme } → { items: string[] }            (18 items to bid on)
 *   POST { kind: 'fifteen', theme } → { cats: { name, items[5] }[] } (5 categories, items priced $1→$5)
 */
const MODEL = 'anthropic/claude-haiku-5.5';

const PROMPTS = {
  auction: (theme: string) => `We're playing an auction draft on a comedy podcast with three friends. Theme: "${theme}".
Each player has $20 to buy the 5 best items for this theme. Write 18 short, varied, funny-but-real items to bid on
(2–5 words each, mix of obviously great, sneaky-good and ridiculous picks). No numbering.
Reply with JSON only: {"items": ["...", ...]}`,
  fifteen: (theme: string) => `We're playing "$15" on a comedy podcast: players have $15 to ${theme.replace(/^\$?15\s*(to)?\s*/i, '')}.
Make exactly 5 categories that matter for that goal. Each category has exactly 5 options priced $1 to $5, cheapest first:
$1 is barely useful or funny-bad, $5 is clearly the best. Options are 1–5 words.
Reply with JSON only: {"cats": [{"name": "...", "items": ["$1 option", "$2", "$3", "$4", "$5 option"]}, ...]}`,
};

export async function POST(req: Request) {
  const { kind, theme } = (await req.json().catch(() => ({}))) as { kind?: string; theme?: string };
  const t = String(theme ?? '').trim().slice(0, 120);
  if ((kind !== 'auction' && kind !== 'fifteen') || !t) return NextResponse.json({ error: 'Give it a theme' }, { status: 400 });

  let token = process.env.AI_GATEWAY_API_KEY;
  if (!token) try { token = await getVercelOidcToken(); } catch { /* not on Vercel */ }
  if (!token) return NextResponse.json({ error: 'Generating isn’t set up here — type the options yourself' }, { status: 503 });

  try {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, messages: [{ role: 'user', content: PROMPTS[kind](t) }] }),
    });
    if (!r.ok) throw new Error(`gateway ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const text: string = (await r.json()).choices?.[0]?.message?.content ?? '';
    const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    const clean = (s: unknown) => String(s ?? '').replace(/^\s*(\$?\d+[.):]?\s*)/, '').trim().slice(0, 40);
    if (kind === 'auction') {
      const items = [...new Set((json.items as unknown[]).map(clean).filter(Boolean))].slice(0, 24);
      if (items.length < 5) throw new Error('too few items');
      return NextResponse.json({ items });
    }
    const cats = (json.cats as { name: unknown; items: unknown[] }[]).slice(0, 5).map((c) => ({ name: clean(c.name), items: (c.items ?? []).slice(0, 5).map(clean) }));
    if (cats.length < 3 || cats.some((c) => !c.name || c.items.length !== 5 || c.items.some((x) => !x))) throw new Error('bad categories');
    return NextResponse.json({ cats });
  } catch (e) {
    console.error('generate failed', e);
    return NextResponse.json({ error: 'Couldn’t generate options — try again or type them yourself' }, { status: 502 });
  }
}
