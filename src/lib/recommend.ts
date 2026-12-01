/**
 * "Do this next": concrete picks for the next episode, from the channel's recent uploads plus what's trending on other
 * podcasts. Every pick names an exact game from the Games tab, a specific story prompt, or a specific topic, and says
 * which of our videos (or which shows) it's based on. Pure; runs in the browser.
 */
import { GAMES as APP_GAMES } from '@/lib/games';
import { fmtLift, normTitle, tagTopics, videoUrl, type Format, type VideoStat } from '@/lib/analytics';
import type { Trends } from '@/lib/trends';

export type Ref = { title: string; url?: string };
export type Rec = { kind: 'game' | 'story' | 'topic' | 'trend' | 'craft'; action: string; why: string; refs: Ref[] };
export type Scored = VideoStat & { lift: number; ageDays?: number };

/** Our videos → which game from the Games tab they show (title, description, hashtags). */
const GAME_MATCH: [string, RegExp][] = [
  ['imposter-question', /imposter question|his question was|the question was|different question/i],
  ['imposter', /imposter|impostor/i],
  ['fast-money', /lip ?read|no sound|fast money/i],
  ['family-feud', /family feud|survey says/i],
  ['fifth-grader', /5th grader|fifth grader/i],
  ['tier-list', /tier ?list|\bs tier\b/i],
  ['blind-ranking', /blind rank/i],
  ['auction-draft', /auction/i],
  ['snake-draft', /snake draft|\bdraft\b/i],
  ['most-likely-to', /most likely/i],
  ['red-green-flag', /red flag|green flag/i],
  ['higher-lower', /higher or lower/i],
  ['trivia', /trivia|quiz/i],
  ['thermostat', /thermostat/i],
  ['name-3-in-5', /name (3|three)/i],
  ['guess-the-sound', /guess the sound/i],
  ['tell-me-without', /tell me without/i],
  ['guess-the-price', /guess the price|price is right/i],
];
export const gameOf = (v: { title: string; desc?: string }) => {
  const text = `${v.title}\n${v.desc ?? ''}`;
  const id = GAME_MATCH.find(([, re]) => re.test(text))?.[0];
  return id ? APP_GAMES.find((g) => g.id === id) : undefined;
};

/** Trending game names (src/lib/trends.ts GAMES) → the closest game in our Games tab, if we have one. */
const TREND_TO_APP: Record<string, string> = {
  'Most likely to': 'most-likely-to', 'Red flag / green flag': 'red-green-flag', 'Tier list / ranking': 'tier-list', 'Blind ranking': 'blind-ranking',
  'Imposter / Among Us': 'imposter', 'Trivia / quiz': 'trivia', 'Family Feud / survey': 'family-feud', 'Price is right / guess the price': 'guess-the-price',
  'Draft / auction': 'auction-draft', 'Higher or lower': 'higher-lower', 'Charades / Pictionary / Heads Up': 'tell-me-without',
};

/** Story / segment prompts per topic: specific enough to put straight on the plan. */
const PROMPTS: Record<string, string[]> = {
  'Desi & culture': ['Rank Pakistani cities (Karachi vs Lahore vs Islamabad) and defend your pick', 'Each of us tells our worst rishta or aunty-interrogation story', 'Desi parent rules we are still scared of as adults', 'React to the most unhinged Pakistani drama scene of the week'],
  'Fast food & restaurants': ['Which fast-food chain fell off the hardest? Each of us defends one', 'Blind taste test: the same order from three chains', 'The most overpriced meal each of us regrets'],
  'Story time': ["Expose each other's weirdest daily habit, with evidence", 'The most embarrassing thing that happened to each of us this year', 'Who in the group would be the worst roommate, and why'],
  'Dating & relationships': ['How many kids do you want? Defend the number', 'Worst first-date story each of us has', 'Red flags we ignored (Red Flag or Green Flag round)'],
  'News': ['We solve one headline of the week in five minutes'],
  'Money & work': ['What would each of us do with $10,000 by tonight', 'Worst job each of us ever had, ranked'],
  'Debate & hot takes': ['One hot take each; the other two get 60 seconds to destroy it'],
  'Sports': ['GOAT debate: one pick each, the others try to cancel it'],
  'Tech': ['Would we let AI run one part of our life for a week? Which part?'],
  'Movies & TV': ['Rank the shows we all watched this year'],
  'Music': ['Blind ranking of five songs each of us picks'],
  'School & life': ['The dumbest thing each of us got in trouble for at school'],
  'Gaming': ['The game each of us was most addicted to, and the worst rage moment'],
  'Food & fruit': ['Blind taste test of three snacks from home vs here'],
};

const short = (s: string, n = 60) => { const t = s.replace(/#\w+/g, '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const pct = (x?: number) => (x == null ? '' : `${Math.round(x)}%`);

export function recommend(vs: Scored[], format: Format, trends: Trends | null, headlines: string[], allVideos: VideoStat[] = vs): Rec[] {
  const recs: Rec[] = [];
  const used = new Set(allVideos.map((v) => normTitle(v.title)));
  const ref = (v: Scored): Ref => ({ title: short(v.title, 70), url: videoUrl(v) });
  const ranked = [...vs].filter((v) => (v.ageDays ?? 99) >= 2).sort((a, b) => b.lift - a.lift);

  // 1. Replay the exact game that worked best.
  const byGame = new Map<string, Scored[]>();
  for (const v of ranked) { const g = gameOf(v); if (g) byGame.set(g.id, [...(byGame.get(g.id) ?? []), v]); }
  const games = [...byGame].map(([id, list]) => ({ g: APP_GAMES.find((x) => x.id === id)!, list, best: list[0] })).sort((a, b) => b.best.lift - a.best.lift);
  const topGame = games.find((x) => x.best.lift >= 1);
  if (topGame) {
    const b = topGame.best;
    recs.push({ kind: 'game', action: `Play ${topGame.g.name} again and clip the reveal${format === 'short' ? ' as a Short' : ''}`,
      why: `“${short(b.title)}” got ${fmtLift(b.lift)} your typical ${format === 'short' ? 'Short' : 'video'}${b.stayedPct != null ? `, ${pct(b.stayedPct)} stayed to watch` : ''}.`, refs: [ref(b)] });
  }
  const weakGame = games.find((x) => x !== topGame && x.best.lift < 0.6 && x.list.length >= 1);

  // 2. Specific story / segment prompts for the best recent topics.
  const topicScore = new Map<string, Scored[]>();
  for (const v of ranked) for (const t of (v.topicsEdited ? v.topics : tagTopics(v.title))) if (t !== 'Other' && t !== 'Games') topicScore.set(t, [...(topicScore.get(t) ?? []), v]);
  const topics = [...topicScore].map(([t, list]) => ({ t, list, lift: list.reduce((a, v) => a + v.lift, 0) / list.length })).filter((x) => x.lift >= 1 && PROMPTS[x.t]).sort((a, b) => b.lift - a.lift);
  const seen = new Set<string>();
  // Follow up the single best recent upload with a specific prompt in the same vein.
  const lead = ranked.find((v) => v.lift >= 1.3 && !gameOf(v));
  if (lead) {
    const t = (lead.topicsEdited ? lead.topics : tagTopics(lead.title)).find((x) => PROMPTS[x]);
    const prompt = t ? PROMPTS[t].find((p) => !used.has(normTitle(p))) ?? PROMPTS[t][0] : undefined;
    recs.push({ kind: 'story', action: prompt ? `Follow up “${short(lead.title, 45)}”: ${prompt.charAt(0).toLowerCase()}${prompt.slice(1)}` : `Do a part two of “${short(lead.title, 60)}”`,
      why: `Your best recent ${format === 'short' ? 'Short' : 'VOD'}: ${fmtLift(lead.lift)} your typical views${lead.stayedPct != null ? `, ${pct(lead.stayedPct)} stayed` : ''}.`, refs: [ref(lead)] });
    seen.add(lead.id);
  }
  for (const tp of topics.slice(0, 3)) {
    if (tp.list.every((v) => seen.has(v.id))) continue; tp.list.forEach((v) => seen.add(v.id));
    if (recs.filter((r) => r.kind === 'story').length >= 2) break;
    if (tp.list.length < 2 && tp.lift < 1.3) continue; // one so-so video is not a pattern
    let prompt = PROMPTS[tp.t].find((p) => !used.has(normTitle(p))) ?? PROMPTS[tp.t][0];
    if (tp.t === 'News' && headlines[0]) prompt = `We solve: ${short(headlines[0], 80)}`;
    recs.push({ kind: 'story', action: prompt, why: `${tp.t} is working: ${tp.list.slice(0, 2).map((v) => `“${short(v.title, 40)}” ${fmtLift(v.lift)}`).join(', ')}.`, refs: tp.list.slice(0, 2).map(ref) });
  }

  // 3. What other podcasts are playing right now.
  if (trends) {
    for (const tg of trends.games.slice(0, 5)) {
      const appId = TREND_TO_APP[tg.name]; const g = appId ? APP_GAMES.find((x) => x.id === appId) : undefined;
      if (g && topGame && (g.id === topGame.g.id || topGame.g.id.startsWith(g.id) || g.id.startsWith(topGame.g.id))) continue; // already the replay pick
      const ex = tg.examples[0]; const shows = [...new Set(tg.examples.map((e) => e.channel))].slice(0, 3).join(', ');
      recs.push({ kind: 'trend', action: g ? `Play ${g.name} (Games tab): other podcasts are doing it now` : `Copy this format: “${short(ex.title, 70)}”`,
        why: `${tg.name}: ${tg.videos} recent ${format === 'short' ? (tg.videos === 1 ? 'Short' : 'Shorts') : (tg.videos === 1 ? 'video' : 'videos')} on ${shows}, ${Math.round(tg.viewsPerDay).toLocaleString()} views a day.`,
        refs: tg.examples.slice(0, 2).map((e) => ({ title: `${e.channel}: ${short(e.title, 60)}`, url: e.url })) });
      break;
    }
    const person = trends.people[0];
    if (person) recs.push({ kind: 'topic', action: `Talk about ${person.name}: on ${person.channels} other podcasts this ${trends.windowDays >= 14 ? 'month' : 'week'}`,
      why: `${person.videos} videos, ${Math.round(person.viewsPerDay).toLocaleString()} views a day.`, refs: person.examples.slice(0, 2).map((e) => ({ title: `${e.channel}: ${short(e.title, 60)}`, url: e.url })) });
  }

  // 4. Craft: hooks for Shorts, the first minutes for long videos.
  if (format === 'short') {
    const withStay = ranked.filter((v) => v.stayedPct != null).sort((a, b) => b.stayedPct! - a.stayedPct!);
    if (withStay.length >= 3) {
      const best = withStay[0], worst = withStay[withStay.length - 1];
      recs.push({ kind: 'craft', action: 'Open every Short on the reaction or punchline, no setup', why: `“${short(best.title, 40)}” kept ${pct(best.stayedPct)} of swipers; “${short(worst.title, 40)}” kept ${pct(worst.stayedPct)}.`, refs: [ref(best), ref(worst)] });
    }
  } else {
    const avd = ranked.map((v) => v.avgViewSec).filter((x): x is number => x != null);
    if (avd.length) { const m = Math.round(avd.reduce((a, x) => a + x, 0) / avd.length / 60); recs.push({ kind: 'craft', action: `Put the best moment in the first ${Math.max(1, m)} minute${m === 1 ? '' : 's'}; cut the slow intro`, why: `Viewers stay ${m || '<1'} min on average on recent episodes.`, refs: [] }); }
  }
  if (weakGame) recs.push({ kind: 'craft', action: format === 'short' ? `Skip ${weakGame.g.name} Shorts for now` : `Skip ${weakGame.g.name} for now, or keep it under 5 minutes`, why: `“${short(weakGame.best.title)}” got ${fmtLift(weakGame.best.lift)} typical views.`, refs: [ref(weakGame.best)] });
  return recs.slice(0, 6).map((r) => ({ ...r, action: r.action.slice(0, 135) }));
}
