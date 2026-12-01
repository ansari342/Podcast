/**
 * Channel analytics (C2 "Works for us", C4). Shared by the Analytics page, the studio Topics tab and anything else that
 * wants to know what works on the channel (e.g. auto-editing). Pure functions, no browser or server APIs, so they run anywhere.
 *
 * Data in: YouTube Studio → Analytics → Advanced mode → Export current view → CSV ("Table data.csv", one row per video).
 * Stored as `analytics/videos.json` in the bucket (see /api/analytics). Read it with GET /api/analytics → { data, insights }.
 * The YouTube Analytics API sync (src/lib/server/youtube.ts) writes the same `VideoStat` rows; both sources merge per video.
 */

export type Format = 'short' | 'long' | 'live';
export type VideoStat = {
  id: string;               // YouTube video id ("Content" column) or a slug of the title
  title: string;
  publishedAt?: number;     // ms
  durationSec?: number;
  format: Format;
  views: number;
  watchHours?: number;
  avgViewSec?: number;      // average view duration
  avgPctViewed?: number;    // average percentage viewed (Shorts can go over 100 when people loop)
  impressions?: number;
  ctr?: number;             // impressions click-through rate, %
  subs?: number;            // subscribers gained (net)
  likes?: number;
  comments?: number;
  shares?: number;
  stayedPct?: number;       // Shorts: "Stayed to watch (%)" — the hook, viewed vs swiped away
  topics: string[];         // auto-tagged from the title; editable on the Analytics page
  topicsEdited?: boolean;
  formatEdited?: boolean;
  moments?: Moment[];        // from the retention curve (YouTube API): link with ?t=<sec>
  desc?: string;           // first lines of the YouTube description (from the public feed)   // set by hand on the Analytics page; kept on every import
};
/** A point in a video worth looking at: a rewatch spike / above-average stretch (good) or a drop-off (bad). */
export type Moment = { t: number; kind: 'spike' | 'strong' | 'drop' | 'weak'; label: string };
export const videoUrl = (v: { id: string; format: Format }, t?: number) => /^[\w-]{11}$/.test(v.id) ? (v.format === 'short' && !t ? `https://www.youtube.com/shorts/${v.id}` : `https://youtu.be/${v.id}${t ? `?t=${Math.floor(t)}` : ''}`) : undefined;
export type AnalyticsData = { videos: VideoStat[]; updatedAt: number; source: 'csv' | 'api'; from?: string; feedsAt?: number };

/* ---------------------------------------------------------------- CSV import */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let f = ''; let q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const num = (s: string | undefined) => { if (s == null) return undefined; const v = parseFloat(s.replace(/[,%\s]/g, '')); return Number.isFinite(v) ? v : undefined; };
/** "0:01:23", "1:23", "83" → seconds */
const secs = (s: string | undefined) => {
  if (!s) return undefined; if (/^\d+(\.\d+)?$/.test(s.trim())) return Number(s);
  const p = s.trim().split(':').map(Number); if (p.some((x) => !Number.isFinite(x))) return undefined;
  return p.reduce((a, x) => a * 60 + x, 0);
};
const date = (s: string | undefined) => { if (!s) return undefined; const t = Date.parse(s); return Number.isFinite(t) ? t : undefined; };

/** Column finders: YouTube Studio's export headers, matched loosely so small wording changes don't break it. */
const COLS: Record<string, RegExp> = {
  id: /^(content|video)$/i, title: /^video title$|^title$/i, published: /publish (time|date)/i, duration: /^duration$/i,
  type: /content type/i, views: /^views$/i, watch: /^watch time \(hours\)$/i, avd: /^average view duration$/i,
  apv: /average percentage viewed/i, impressions: /^impressions$/i, ctr: /impressions click-through rate/i,
  subs: /^subscribers$/i, likes: /^likes$/i, comments: /^comments/i, shares: /^shares$/i, stayed: /stayed to watch/i,
};

/** Turns a YouTube Studio "Table data.csv" into rows. Throws a friendly error when it isn't one. */
export function videosFromCsv(text: string): VideoStat[] {
  const rows = parseCsv(text); if (rows.length < 2) throw new Error('That file has no rows.');
  const head = rows[0].map((h) => h.trim());
  const col = (k: string) => head.findIndex((h) => COLS[k].test(h));
  const ix = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)])) as Record<string, number>;
  if (ix.title < 0 || ix.views < 0) {
    if (head.some((h) => /^date$/i.test(h))) throw new Error('This is the daily chart file. Upload “Table data.csv” from the same export (or the whole .zip).');
    throw new Error('This doesn’t look like a YouTube Studio export: no “Video title” and “Views” columns.');
  }
  const out: VideoStat[] = [];
  for (const r of rows.slice(1)) {
    const g = (k: string) => (ix[k] >= 0 ? r[ix[k]]?.trim() : undefined);
    const title = g('title') ?? ''; const id = g('id') ?? '';
    if (!title || /^total$/i.test(id) || /^total$/i.test(title)) continue;
    const durationSec = secs(g('duration'));
    const type = (g('type') ?? '').toLowerCase();
    const format: Format = /short/.test(type) || /#shorts?\b/i.test(title) || (!type && durationSec != null && durationSec <= 180) ? 'short' : /live/.test(type) ? 'live' : 'long';
    out.push({
      id: id || `title:${slug(title)}`, title, publishedAt: date(g('published')), durationSec, format,
      views: num(g('views')) ?? 0, watchHours: num(g('watch')), avgViewSec: secs(g('avd')), avgPctViewed: num(g('apv')),
      impressions: num(g('impressions')), ctr: num(g('ctr')), subs: num(g('subs')), likes: num(g('likes')),
      comments: num(g('comments')), shares: num(g('shares')), stayedPct: num(g('stayed')), topics: tagTopics(title),
    });
  }
  if (!out.length) throw new Error('No videos found in that file.');
  return out;
}

export const normTitle = (s: string) => s.toLowerCase().replace(/#\w+/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * Merge new rows over stored ones. Only fields present in the new row replace stored values (a CSV with fewer metric
 * columns keeps the rest); hand-edited topics and format are always kept.
 * `only`: restrict which fields the new rows may set (e.g. a CSV while YouTube is connected adds only impressions/CTR,
 * so a 365-day export can't mix into the API's lifetime numbers). `replace`: the new rows are the whole snapshot —
 * videos missing from it are dropped, so two exports of different date ranges never mix.
 */
export function mergeVideos(old: VideoStat[], incoming: VideoStat[], opts: { only?: (keyof VideoStat)[]; replace?: boolean } = {}): VideoStat[] {
  const map = new Map(old.map((v) => [v.id, v]));
  const next = new Map(opts.replace ? [] : map);
  for (const v of incoming) {
    const prev = map.get(v.id);
    if (opts.only && !prev) continue;
    let known = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)) as Partial<VideoStat>;
    if (opts.only) known = Object.fromEntries(Object.entries(known).filter(([k]) => opts.only!.includes(k as keyof VideoStat)));
    const m = { ...prev, ...known } as VideoStat;
    if (prev?.topicsEdited) { m.topics = prev.topics; m.topicsEdited = true; }
    if (prev?.formatEdited) { m.format = prev.format; m.formatEdited = true; }
    next.set(v.id, m);
  }
  if (opts.only) for (const [id, v] of map) if (!next.has(id)) next.set(id, v);
  return [...next.values()];
}

/** Fields only the Studio CSV has (the API doesn't expose them). */
export const CSV_ONLY: (keyof VideoStat)[] = ['impressions', 'ctr', 'stayedPct'];

/* ---------------------------------------------------------------- Topics */

/** Topic buckets for titles, headlines and debates. First match wins order only for display; a title can have several. */
export const TOPICS: [string, RegExp][] = [
  ['Games', /\b(imposter|lip reading|fast money|family feud|5th grader|fifth grader|auction|draft|most likely|red flag|green flag|higher or lower|trivia|thermostat|name 3|guess the (sound|price)|tell me without|blind rank|game|quiz|challenge)\b/i],
  ['Sports', /\b(nba|nfl|mlb|nhl|fifa|ufc|soccer|football|basketball|baseball|cricket|tennis|golf|f1|formula 1|olympic|super bowl|world cup|playoffs?|lebron|messi|ronaldo|curry|mahomes|athlete|coach|team|league|match|goat|mvp|championship|tournament|overtime|quarterback|striker|transfer|injury|stadium|lakers|celtics|warriors|knicks|cowboys|chiefs|yankees|dodgers|real madrid|barcelona|man (city|united)|arsenal|liverpool)\b/i],
  ['Tech', /\b(ai|chatgpt|openai|claude|gemini|apple|iphone|android|google|tesla|elon|musk|meta|tiktok|app|robot|crypto|bitcoin|tech|gadget|startup|silicon)\b/i],
  ['Gaming', /\b(gta|fortnite|minecraft|call of duty|cod|xbox|playstation|ps5|nintendo|switch|steam|video ?games?|gamer|esports)\b/i],
  ['Movies & TV', /\b(movie|film|netflix|marvel|dc|disney|oscars?|trailer|series|season|episode|actor|actress|hollywood|box office|anime|tv show|hbo)\b/i],
  ['Music', /\b(album|song|rapper|rap|drake|kendrick|taylor swift|beyonc[eé]|concert|tour|grammys?|spotify|music|artist|singer)\b/i],
  ['Fast food & restaurants', /\b(restaurants?|burgers?|pizza|fries|fried chicken|mcdonald'?s|chipotle|taco bell|pizza hut|kfc|wendy'?s|subway|domino'?s|costco|trader joe'?s|chick-fil-a|in-n-out|five guys|popeyes|fast food|menu|takeout|delivery)\b/i],
  ['Food & fruit', /\b(food|eat|ate|recipe|cook|taste test|snack|spicy|fruits?|apples?|banana'?s?|lemons?|limes?|mango(es)?|pineapples?|strawberr(y|ies)|coconuts?|nectarines?|peach(es)?|grapes?|watermelon|dessert|drink|coffee|boba|chicken)\b/i],
  ['Dating & relationships', /\b(dating|date|girlfriend|boyfriend|wife|husband|marriage|married|wedding|relationship|crush|ex|single|love|rizz|situationship)\b/i],
  ['Money & work', /\b(money|rich|salary|job|work|boss|career|million|billion|invest|stocks?|rent|price|cost|expensive|cheap|tax|business|hustle)\b/i],
  ['School & life', /\b(school|college|university|teacher|exam|class|childhood|parents?|mom|dad|family(?! feud)|kids?|growing up)\b/i],
  ['Desi & culture', /\b(pakistan(i)?|karachi|lahore|islamabad|desi|india(n)?|bollywood|urdu|hindi|eid|ramadan|chai|biryani|aunt(y|ies)|rishta|dramas?)\b/i],
  ['News', /\b(news|president|election|trump|biden|congress|government|law|court|war|police|tariffs?|economy|viral|trend(ing)?|controversy|scandal|drama)\b/i],
  ['Debate & hot takes', /\b(debates?|hot take|unpopular opinion|overrated|underrated|vs\.?|versus|would you rather|who wins|better|worst|best|ranking|ranked|rank|s tier|tier|argue|controversial|op)\b/i],
  ['Story time', /\b(story ?time|storytime|craziest|embarrassing|confess|confession|that time|our friend|weird(est)?|habits?|exposed?|believes|showers?|worst day|caught)\b/i],
];
export function tagTopics(title: string): string[] {
  const t = TOPICS.filter(([, re]) => re.test(title)).map(([n]) => n);
  return t.length ? t : ['Other'];
}

/* ---------------------------------------------------------------- Analysis */

export type Insight = { title: string; body: string; tone: 'good' | 'bad' | 'info' };
export type Group = { name: string; videos: number; medianViews: number; lift: number; avgPctViewed?: number; ctr?: number; subsPer?: number };
export type Insights = {
  summary: { videos: number; shorts: number; long: number; views: number; watchHours: number; subs: number; from?: number; to?: number };
  formats: Group[];
  topics: Group[];       // sorted best first; lift = median of (views ÷ median views of that format)
  lengths: Group[];      // long form by length bucket
  days: Group[];         // by publish weekday
  top: (VideoStat & { lift: number })[];
  insights: Insight[];
  week: string[];        // suggestions for this week's agenda, short enough to be plan items
  topicLift: Record<string, number>; // for ranking headlines/debates (C4)
};

const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a: (number | undefined)[]) => { const v = a.filter((x): x is number => x != null); return v.length ? v.reduce((p, x) => p + x, 0) / v.length : undefined; };
const sum = (a: (number | undefined)[]) => a.reduce<number>((p, x) => p + (x ?? 0), 0);
export const fmtNum = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
export const fmtLift = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}×`;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FORMAT_NAME: Record<Format, string> = { short: 'Shorts', long: 'Long form', live: 'Live' };

function group(name: string, vs: (VideoStat & { lift: number })[]): Group {
  const shown = vs.filter((v) => (v.impressions ?? 0) > 0);
  return { name, videos: vs.length, medianViews: median(vs.map((v) => v.views)), lift: median(vs.map((v) => v.lift)),
    avgPctViewed: mean(vs.map((v) => v.avgPctViewed)), ctr: shown.length ? mean(shown.map((v) => v.ctr)) : undefined, subsPer: mean(vs.map((v) => v.subs)) };
}

export function analyze(videos: VideoStat[]): Insights {
  // Views are compared within a format: a Short and a full episode live on different scales.
  const base: Record<string, number> = {};
  for (const f of ['short', 'long', 'live'] as Format[]) base[f] = median(videos.filter((v) => v.format === f).map((v) => v.views)) || 1;
  // Auto tags are recomputed so stored data follows the current TOPICS list; hand-edited tags are kept.
  const vs = videos.map((v) => ({ ...v, topics: v.topicsEdited ? v.topics : tagTopics(v.title), lift: v.views / base[v.format] }));
  const by = <K extends string>(key: (v: (typeof vs)[number]) => K[] | K | undefined) => {
    const m = new Map<K, typeof vs>();
    for (const v of vs) { const k = key(v); for (const x of k == null ? [] : Array.isArray(k) ? k : [k]) m.set(x, [...(m.get(x) ?? []), v]); }
    return m;
  };
  const dates = vs.map((v) => v.publishedAt).filter((x): x is number => x != null);
  const summary = { videos: vs.length, shorts: vs.filter((v) => v.format === 'short').length, long: vs.filter((v) => v.format === 'long').length,
    views: sum(vs.map((v) => v.views)), watchHours: sum(vs.map((v) => v.watchHours)), subs: sum(vs.map((v) => v.subs)),
    from: dates.length ? Math.min(...dates) : undefined, to: dates.length ? Math.max(...dates) : undefined };

  const formats = [...by((v) => v.format)].map(([f, g]) => ({ ...group(FORMAT_NAME[f], g), totalViews: sum(g.map((v) => v.views)) }));
  const topics = [...by((v) => v.topics)].map(([t, g]) => group(t, g)).sort((a, b) => b.lift - a.lift || b.videos - a.videos);
  const bucket = (s?: number) => s == null ? undefined : s < 20 * 60 ? 'Under 20 min' : s < 45 * 60 ? '20–45 min' : s < 75 * 60 ? '45–75 min' : 'Over 75 min';
  const lengths = [...by((v) => (v.format === 'long' ? bucket(v.durationSec) : undefined))].map(([k, g]) => group(k, g))
    .sort((a, b) => ['Under 20 min', '20–45 min', '45–75 min', 'Over 75 min'].indexOf(a.name) - ['Under 20 min', '20–45 min', '45–75 min', 'Over 75 min'].indexOf(b.name));
  const days = [...by((v) => (v.publishedAt ? DAYS[new Date(v.publishedAt).getDay()] : undefined))].map(([k, g]) => group(k, g)).sort((a, b) => b.lift - a.lift);
  const top = [...vs].sort((a, b) => b.lift - a.lift).slice(0, 8);

  const ins: Insight[] = []; const week: string[] = [];
  const solid = topics.filter((t) => t.videos >= 2 && t.name !== 'Other');
  const best = solid.filter((t) => t.lift >= 1.15).slice(0, 3);
  const worst = [...solid].reverse().find((t) => t.lift <= 0.75 && t.videos >= 3);

  // Topics
  if (best.length) {
    ins.push({ tone: 'good', title: `${best[0].name} is your strongest topic`, body: `${best[0].videos} videos, ${fmtLift(best[0].lift)} the views of a typical upload in the same format.${best[1] ? ` Next: ${best.slice(1).map((t) => `${t.name} (${fmtLift(t.lift)})`).join(', ')}.` : ''}` });
    week.push(`Lead story: a ${best[0].name.toLowerCase()} topic (${fmtLift(best[0].lift)} usual views)`);
    if (best[1]) week.push(`Second block: ${best[1].name.toLowerCase()} (${fmtLift(best[1].lift)} usual views)`);
  }
  if (worst && worst.name !== 'Games') ins.push({ tone: 'bad', title: `${worst.name} underperforms`, body: `${worst.videos} videos at ${fmtLift(worst.lift)} typical views. Keep it short or fold it into a stronger segment.` });

  // Games as a format
  const games = topics.find((t) => t.name === 'Games');
  if (games && games.videos >= 2) {
    ins.push({ tone: games.lift >= 1 ? 'good' : games.lift < 0.8 ? 'bad' : 'info', title: games.lift >= 1 ? 'Game segments pull views' : games.lift < 0.8 ? 'Game videos lag behind' : 'Game segments are average', body: `${games.videos} game videos at ${fmtLift(games.lift)} typical views${games.avgPctViewed ? `, ${Math.round(games.avgPctViewed)}% watched on average` : ''}.` });
    const gv = vs.filter((v) => v.topics.includes('Games')).sort((a, b) => b.lift - a.lift);
    const bestGame = gv.find((v) => v.format === 'long') ?? gv[0];
    if (games.lift >= 1) week.push(`Game: repeat the format from “${bestGame.title.replace(/#\w+/g, '').trim().slice(0, 60)}”`);
  }

  // Shorts vs long form
  const sh = vs.filter((v) => v.format === 'short'); const lf = vs.filter((v) => v.format === 'long');
  if (sh.length && lf.length) {
    const shSubs = mean(sh.map((v) => v.subs)); const lfSubs = mean(lf.map((v) => v.subs));
    const shViews = sum(sh.map((v) => v.views)); const share = shViews / (summary.views || 1);
    ins.push({ tone: 'info', title: `Shorts bring ${Math.round(share * 100)}% of views`, body: `${sh.length} Shorts vs ${lf.length} long videos. Median views: Shorts ${fmtNum(base.short)}, long form ${fmtNum(base.long)}.${shSubs != null && lfSubs != null ? ` Subscribers per video: Shorts ${shSubs.toFixed(1)}, long form ${lfSubs.toFixed(1)}.` : ''}` });
    const perEpisode = sh.length / Math.max(1, lf.length);
    if (share > 0.4 && perEpisode < 3) week.push(`Cut ${Math.max(3, Math.ceil(perEpisode) + 1)} Shorts from this episode (mark them with M while recording)`);
  } else if (!sh.length && lf.length >= 3) {
    ins.push({ tone: 'info', title: 'No Shorts yet', body: 'Every upload is long form. Clipping 2–3 Shorts per episode is the cheapest way to test new topics.' });
    week.push('Mark 3 moments for Shorts while recording (press M)');
  }

  // Retention
  const lfAvd = mean(lf.map((v) => v.avgViewSec)); const lfPct = mean(lf.map((v) => v.avgPctViewed));
  if (lf.length && lfAvd) {
    const r = [...lf].filter((v) => v.avgPctViewed != null).sort((a, b) => (b.avgPctViewed ?? 0) - (a.avgPctViewed ?? 0))[0];
    ins.push({ tone: 'info', title: `Long form holds viewers ${Math.round(lfAvd / 60)} min on average`, body: `${lfPct ? `${Math.round(lfPct)}% of each video watched on average. ` : ''}${r ? `Best retention: “${r.title}” (${Math.round(r.avgPctViewed ?? 0)}%).` : ''}` });
    if (lfAvd < 8 * 60) week.push(`Put the best segment in the first ${Math.max(2, Math.round(lfAvd / 120))} minutes; viewers leave around ${Math.round(lfAvd / 60)} min`);
  }
  const sweet = lengths.filter((l) => l.videos >= 2).sort((a, b) => b.lift - a.lift)[0];
  if (sweet && sweet.lift >= 1.1 && lengths.filter((l) => l.videos >= 2).length > 1) {
    ins.push({ tone: 'good', title: `${sweet.name} episodes do best`, body: `${sweet.videos} episodes at ${fmtLift(sweet.lift)} typical views.` });
    week.push(`Aim for ${sweet.name.toLowerCase()} in the final cut`);
  }
  const shPct = mean(sh.map((v) => v.avgPctViewed)); const stayed = mean(sh.map((v) => v.stayedPct));
  if (sh.length >= 3 && (shPct != null || stayed != null)) {
    const hookBest = [...sh].sort((a, b) => (b.stayedPct ?? b.avgPctViewed ?? 0) - (a.stayedPct ?? a.avgPctViewed ?? 0))[0];
    ins.push({ tone: (stayed ?? 70) >= 70 && (shPct ?? 80) >= 80 ? 'good' : 'info', title: 'Shorts hooks', body: `${stayed != null ? `${Math.round(stayed)}% stay to watch instead of swiping. ` : ''}${shPct != null ? `Average Short is watched ${Math.round(shPct)}%${shPct > 100 ? ' (people loop them)' : ''}. ` : ''}Best hook: “${hookBest.title}”.` });
  }

  // Hooks: titles and thumbnails (impressions click-through rate)
  const withCtr = vs.filter((v) => v.ctr != null && (v.impressions ?? 0) >= 100);
  if (withCtr.length >= 6) {
    const feats: [string, (t: string) => boolean, string][] = [
      ['a question', (t) => /\?/.test(t), 'Title it as a question'],
      ['a number', (t) => /\d/.test(t), 'Put a number in the title'],
      ['a name', (t) => /\b[A-Z][a-z]+ [A-Z][a-z]+\b/.test(t.replace(/^\S+\s/, '')), 'Name a person in the title'],
      ['an all-caps word', (t) => /\b[A-Z]{3,}\b/.test(t), 'Use one ALL-CAPS word in the title'],
      ['under 50 characters', (t) => t.length < 50, 'Keep the title under 50 characters'],
    ];
    const res = feats.map(([label, fn, tip]) => {
      const yes = withCtr.filter((v) => fn(v.title)); const no = withCtr.filter((v) => !fn(v.title));
      return { label, tip, n: yes.length, d: yes.length >= 3 && no.length >= 3 ? median(yes.map((v) => v.ctr!)) - median(no.map((v) => v.ctr!)) : 0, yes: median(yes.map((v) => v.ctr!)), no: median(no.map((v) => v.ctr!)) };
    }).filter((r) => Math.abs(r.d) >= 0.5).sort((a, b) => b.d - a.d);
    const ctrAll = median(withCtr.map((v) => v.ctr!));
    if (res[0] && res[0].d > 0) { ins.push({ tone: 'good', title: `Titles with ${res[0].label} get clicked more`, body: `${res[0].yes.toFixed(1)}% click-through vs ${res[0].no.toFixed(1)}% without (${res[0].n} videos). Channel median: ${ctrAll.toFixed(1)}%.` }); week.push(res[0].tip); }
    const neg = res.find((r) => r.d < 0); if (neg) ins.push({ tone: 'bad', title: `Titles with ${neg.label} get fewer clicks`, body: `${neg.yes.toFixed(1)}% vs ${neg.no.toFixed(1)}% click-through.` });
  }

  // When to post
  const goodDay = days.filter((d) => d.videos >= 2)[0];
  if (goodDay && days.filter((d) => d.videos >= 2).length >= 3 && goodDay.lift >= 1.2) { ins.push({ tone: 'info', title: `${goodDay.name} uploads do best`, body: `${goodDay.videos} videos at ${fmtLift(goodDay.lift)} typical views.` }); week.push(`Publish on ${goodDay.name}`); }

  const topicLift = Object.fromEntries(topics.filter((t) => t.videos >= 2 && t.name !== 'Other').map((t) => [t.name, t.lift]));
  return { summary, formats, topics, lengths, days, top, insights: ins, week: week.map((w) => w.slice(0, 135)), topicLift };
}

/** C4: how well a headline or debate fits what works on the channel (1 = typical). Undefined when we can't tell. */
export function topicFit(text: string, topicLift: Record<string, number>): { lift: number; topic: string } | undefined {
  const hits = tagTopics(text).filter((t) => topicLift[t] != null).map((t) => ({ topic: t, lift: topicLift[t] })).sort((a, b) => b.lift - a.lift);
  return hits[0];
}
