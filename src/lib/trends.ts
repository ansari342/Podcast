/**
 * What's trending on other podcasts (Analytics → Trending). Pure helpers; fetching lives in /api/trends.
 *
 * Source: the public YouTube upload feeds of the biggest friend-group / game podcasts (Shorts and long-form feeds are
 * separate playlists: UUSH… and UULF…), last 21 days, ranked by views per day so only active, recent videos count.
 * When YouTube is connected, /api/trends also searches all of YouTube for podcast uploads from the last 7 days.
 * Edit PEERS to change which shows are watched.
 */
import { tagTopics } from '@/lib/analytics';

export const PEERS: { name: string; id: string }[] = [
  { name: 'Sidemen', id: 'UCDogdKl7t7NHzQ95aEwkdMw' },
  { name: 'MoreSidemen', id: 'UCh5mLn90vUaB1PbRRx_AiaA' },
  { name: 'Beta Squad', id: 'UCxOzbkk0bdVl6-tH1Fcajfg' },
  { name: 'Trash Taste', id: 'UCcmxOGYGF51T1XsqQLewGtQ' },
  { name: 'The Yard', id: 'UCGbg3DjQdcqWwqOLHpYHXIg' },
  { name: 'Impaulsive', id: 'UCGeBogGDZ9W3dsGx-mWQGJA' },
  { name: 'Smosh Pit', id: 'UCYJPby9DRCteedh5tfxVbrw' },
  { name: 'Distractible', id: 'UCUEUEcxMUWAw1w2BPgwe2qQ' },
  { name: 'Dropout', id: 'UCPDXXXJj9nax0fr0Wfc048g' },
  { name: 'Chuckle Sandwich', id: 'UCp4csaOD64mSzPxbfuzJcuA' },
  { name: 'H3 Podcast', id: 'UCLtREJY21xRfCuEKvdki1Kw' },
  { name: 'Zach Sang Show', id: 'UCAJnnJPeWf45gPDuQ15-Z6w' },
];

/** Game / segment formats, matched in titles. Name → pattern. */
export const GAMES: [string, RegExp][] = [
  ['Would you rather', /would you rather/i],
  ['Smash or pass', /smash or pass/i],
  ['Most likely to', /most likely/i],
  ['Red flag / green flag', /red flag|green flag/i],
  ['Tier list / ranking', /tier ?list|\branked\b|\branking\b|\brank (every|the|all)\b/i],
  ['Blind ranking', /blind rank/i],
  ['Imposter / Among Us', /imposter|impostor|among us|undercover|spy\b/i],
  ['Guess who / guess the…', /\bguess (who|the|what|which|my|their)\b|guessing/i],
  ['Trivia / quiz', /trivia|\bquiz\b|jeopardy|spelling bee|5th grader|fifth grader|smarter than/i],
  ['Family Feud / survey', /family feud|survey says/i],
  ['Price is right / guess the price', /price is right|guess the price|how much (is|does)/i],
  ['Hide and seek', /hide (and|&|n) seek/i],
  ['Draft / auction', /\bdraft\b|auction/i],
  ['Blind taste test', /taste test|blind taste|food review|mukbang|eat(ing)? every/i],
  ['Dating / speed dating', /speed dating|blind date|dating show|\bdate (the|my|a)\b|love island/i],
  ['Lie detector / truth', /lie detector|truth or (drink|dare)|never have i ever|hot seat/i],
  ['Higher or lower', /higher or lower/i],
  ['Charades / Pictionary / Heads Up', /charades|pictionary|heads up|lip ?reading|whisper challenge/i],
  ['Geography / GeoGuessr', /geoguessr|geography|guess the country|flags?\b/i],
  ['Challenge / vs', /challenge|\b1v1\b|\bvs\.?\b|versus|battle|competition/i],
  ['Reacts', /\breact(s|ing|ion)?\b/i],
  ['Hot takes / debate', /hot takes?|debate|unpopular opinion|overrated|underrated|controversial/i],
  ['Storytime', /story ?time|craziest|worst (date|day|experience)|confess/i],
];

export type FeedVideo = { id: string; title: string; channel: string; publishedAt: number; views: number; format: 'short' | 'long'; url: string; desc?: string };
export type TrendItem = { name: string; videos: number; channels: number; viewsPerDay: number; examples: (FeedVideo & { perDay: number })[] };
export type Trends = { format: 'short' | 'long'; games: TrendItem[]; topics: TrendItem[]; people: TrendItem[]; top: (FeedVideo & { perDay: number })[]; sources: string[]; videos: number; updatedAt: number; windowDays: number };

/** Parses a YouTube Atom feed (works for channel and playlist feeds). */
export function parseFeed(xml: string, format: 'short' | 'long'): FeedVideo[] {
  const channel = decode(xml.match(/<author>\s*<name>([^<]+)<\/name>/)?.[1] ?? '');
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const e = m[1]; const id = e.match(/<yt:videoId>([^<]+)/)?.[1] ?? '';
    return { id, title: decode(e.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''), channel, publishedAt: Date.parse(e.match(/<published>([^<]+)/)?.[1] ?? ''),
      views: Number(e.match(/<media:statistics views="(\d+)"/)?.[1] ?? 0), desc: decode(e.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] ?? '').slice(0, 400), format, url: format === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}` };
  }).filter((v) => v.id && Number.isFinite(v.publishedAt));
}
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

const STOP = new Set(['The', 'A', 'An', 'I', 'We', 'You', 'He', 'She', 'They', 'My', 'Our', 'Your', 'This', 'That', 'What', 'Who', 'Why', 'How', 'When', 'Where', 'Is', 'Are', 'Was', 'Do', 'Did', 'Does', 'Can', 'If', 'In', 'On', 'At', 'Of', 'To', 'For', 'With', 'And', 'But', 'Or', 'Not', 'No', 'Yes', 'It', 'Its', 'Me', 'Us', 'Him', 'Her', 'Them', 'Be', 'Get', 'Got', 'Ft', 'Feat', 'Episode', 'Ep', 'Podcast', 'Full', 'Part', 'New', 'Every', 'Most', 'Best', 'Worst', 'Shorts', 'Sidemen', 'Beta', 'Squad', 'Trash', 'Taste', 'Yard', 'Impaulsive', 'Smosh', 'Pit', 'Dropout', 'Distractible', 'Chuckle', 'Sandwich', 'Zach', 'Sang', 'Show', 'H3', 'Day', 'Week', 'Year', 'Time', 'Ever', 'All', 'One', 'Two', 'Three']);

/** Groups recent feed videos into trending games, topics and names, weighted by views per day. */
export function trendsFrom(videos: FeedVideo[], format: 'short' | 'long', now = Date.now(), windowDays = 21): Omit<Trends, 'sources' | 'updatedAt'> {
  const recent = videos.filter((v) => v.format === format && now - v.publishedAt < windowDays * 864e5 && now - v.publishedAt > 0)
    .map((v) => ({ ...v, perDay: v.views / Math.max(0.5, (now - v.publishedAt) / 864e5) }));
  const bucket = (keyOf: (v: (typeof recent)[number]) => string[]) => {
    const m = new Map<string, typeof recent>();
    for (const v of recent) for (const k of new Set(keyOf(v))) m.set(k, [...(m.get(k) ?? []), v]);
    return [...m].map(([name, vs]) => ({ name, videos: vs.length, channels: new Set(vs.map((v) => v.channel)).size,
      viewsPerDay: vs.reduce((a, v) => a + v.perDay, 0), examples: [...vs].sort((a, b) => b.perDay - a.perDay).slice(0, 3) }))
      .sort((a, b) => b.viewsPerDay - a.viewsPerDay);
  };
  const games = bucket((v) => GAMES.filter(([, re]) => re.test(v.title)).map(([n]) => n));
  const topics = bucket((v) => tagTopics(v.title).filter((t) => t !== 'Other' && t !== 'Games'));
  // Names in the news: capitalised words/pairs that show up on more than one show.
  const people = bucket((v) => (v.title.match(/\b[A-Z][a-zA-Z'’.]+(?:\s[A-Z][a-zA-Z'’.]+)?\b/g) ?? [])
    .map((w) => w.replace(/['’]s$/, '')).filter((w) => !w.split(' ').some((x) => STOP.has(x)) && w.length > 2 && !/^[A-Z]{2,}$/.test(w)))
    .filter((p) => p.channels >= 2);
  return { format, games: games.slice(0, 8), topics: topics.slice(0, 8), people: people.slice(0, 8), top: [...recent].sort((a, b) => b.perDay - a.perDay).slice(0, 10), videos: recent.length, windowDays };
}
