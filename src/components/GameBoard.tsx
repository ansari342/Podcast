'use client';
import { useEffect, useState } from 'react';
import type { SharedStore } from '@/lib/sync';
import type { Person } from '@/hooks/useLiveRoom';
import { GAMES, rulesFor, type GameId } from '@/lib/games';
import * as C from '@/lib/gameContent';
import { autoPoints, matchAnswer, newFastMoneyRound, norm, simulateSurvey, SURVEYS, type Survey } from '@/lib/fastMoney';
import { isRight, newBoard, type Q5 } from '@/lib/fifthGrader';
import { BUDGET15, GOALS15, type Category15, type Goal15 } from '@/lib/fifteen';
import { hostColor } from '@/lib/hostColors';
import { Icon } from '@/components/Icon';

/**
 * Every game board (G1–G30). State lives in the shared store under `g.<round>.` so all browsers stay in sync;
 * per-person facts (answers, votes, sealed bids) go under their own key. Secrets are shown only to the person
 * who should see them, soundproofed waiting players never see upcoming questions, and recordings never show secrets.
 */
type M = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type GameRef = { id: GameId; round: number };

const ids = (people: Person[]) => people.map((p) => p.identity);

function initMeta(id: GameId, people: Person[]): M {
  const who = ids(people);
  const someone = () => C.pick(who);
  switch (id) {
    case 'imposter': { const cat = C.pick(Object.keys(C.IMPOSTER)); return { phase: 'clues', cat, word: C.pick(C.IMPOSTER[cat]), imp: someone(), order: C.shuffle(who) }; }
    case 'imposter-question': { const [q, iq] = C.pick(C.IMPOSTER_QUESTIONS); const imp = someone(); return { phase: 'answer', q, iq, imp, reader: C.pick(who.filter((w) => w !== imp)) ?? imp }; }
    case 'tier-list': { const t = C.pick(C.TIER_LISTS); return { topic: t.topic, items: t.items }; }
    case 'fast-money': { const asker = someone(); return { phase: 'ask', asker, guessers: who.filter((w) => w !== asker), qs: newFastMoneyRound(5), i: 0 }; }
    case 'blind-ranking': { const t = C.pick(C.BLIND_RANKING); return { topic: t.topic, items: C.shuffle(t.items), mode: 'slots' }; }
    case 'auction-draft': { const p = C.pick(C.DRAFT_POOLS); return { phase: 'bid', cat: p.cat, pool: C.shuffle(p.items).slice(0, Math.max(13, 5 * who.length + 3)) }; }
    case 'snake-draft': return { phase: 'pick', cat: C.pick(C.SNAKE_CATEGORIES), order: C.shuffle(who), rounds: 5 };
    case 'most-likely-to': return { prompt: C.pick(C.MOST_LIKELY) };
    case 'red-green-flag': return { prompt: C.pick(C.FLAGS) };
    case 'higher-lower': { const pack = C.HIGHER_LOWER_PACKS[0]; return { pack: pack.name, unit: pack.unit, prefix: pack.prefix ?? '', items: C.shuffle(pack.items), order: who }; }
    case 'trivia': return { ...C.pick(C.TRIVIA) };
    case 'family-feud': { const sv = simulateSurvey(C.pick(SURVEYS)); return { survey: { q: sv.q, answers: sv.answers.slice(0, 8) } }; }
    case 'fifth-grader': return { board: newBoard() };
    case 'fifteen': return { g15: C.pick(GOALS15) };
    case 'fast-money-mod': return { phase: 'play', order: C.shuffle(who), qs: newFastMoneyRound(5), turn: 0 };
    case 'rare-air': return { phase: 'play', order: C.shuffle(who), qs: newFastMoneyRound(5), turn: 0, rare: true };
    case 'thermostat': case 'thermostat-questions': return { holder: someone(), n: 1 + Math.floor(Math.random() * 10), prompts: C.shuffle(C.THERMO_PROMPTS).slice(0, 4) };
    case 'name-3-in-5': return { cats: C.shuffle(C.NAME3), order: C.shuffle(who) };
    case 'guess-the-sound': return { maker: someone(), sound: C.pick(C.SOUNDS_TO_MAKE) };
    case 'guess-who-what': return { order: C.shuffle(who) };
    case 'tell-me-without': return { describer: someone(), word: C.pick(C.TELL_WORDS), twist: C.pick(C.TELL_TWISTS) };
    case 'guess-the-price': return { ...C.pick(C.PRICES) };
    case 'wavelength': { const [left, right] = C.pick(C.WAVELENGTH_SPECTRUMS); return { psychic: someone(), left, right, target: 12 + Math.floor(Math.random() * 77) }; }
    case 'bracket': { const b = C.pick(C.BRACKETS); return { title: b.title, items: b.items }; }
    case 'two-truths': return { speaker: someone() };
    case 'hot-take': return { take: C.pick(C.HOT_TAKES) };
    case 'secret-number': {
      const max = 100;
      const nums = Object.fromEntries(who.map((id) => [id, 1 + Math.floor(Math.random() * max)]));
      return { max, nums };
    }
  }
}

/** Start a game (or a new round of the current one). */
export function startGame(store: SharedStore, id: GameId, people: Person[], patch: M = {}) {
  const round = (store.get<GameRef>('game')?.round ?? 0) + 1;
  store.setMany({ game: { id, round }, [`g.${round}.m`]: { ...initMeta(id, people), ...patch } });
}
export const endGame = (store: SharedStore) => store.set('game', null);

const metaOf = (s: SharedStore) => { const g = s.get<GameRef>('game'); return g ? { g, m: (s.get<M>(`g.${g.round}.m`) ?? {}) } : null; };

/**
 * Audio isolation for live games:
 * - G27/G29 (Fast Money / Rare Air): a player waiting for their turn is soundproofed from BOTH the active player
 *   AND the moderator so they can't hear questions or reactions.
 * - G3 (Fast Money, no sound): guessers can't hear the asker (lip reading).
 */
export function mutedForMe(s: SharedStore, me: string): string[] {
  const x = metaOf(s); if (!x) return [];
  if (x.g.id === 'fast-money-mod' || x.g.id === 'rare-air') {
    const pl = fmmPlayers(x.m); const turn = x.m.turn ?? 0; const cur = pl[turn]; const mine = pl.indexOf(me);
    if (x.m.phase === 'play' && cur && mine > turn) {
      const muted = new Set<string>(pl.slice(0, turn + 1));
      if (x.m.host) muted.add(x.m.host);
      muted.delete(me);
      return [...muted];
    }
    return [];
  }
  if (x.g.id === 'fast-money') {
    return x.m.phase === 'ask' && x.m.asker !== me ? [x.m.asker] : [];
  }
  return [];
}

/** G21: the sound maker's video is hidden from the guessers until revealed. */
export function hiddenForMe(s: SharedStore, me: string): string[] {
  const x = metaOf(s); if (!x || x.g.id !== 'guess-the-sound') return [];
  return !s.get(`g.${x.g.round}.revealed`) && x.m.maker !== me ? [x.m.maker] : [];
}

const fmtHL = (val: number, unit?: string, prefix?: string) => `${prefix ?? ''}${val.toLocaleString()}${unit ? (unit === 'M' ? 'M' : ` ${unit}`) : ''}`;

/** What the active episode video shows for the game (never leaks secrets before reveal). */
export function caption(s: SharedStore, people: Person[]): { title: string; big: string; lines: string[]; table?: FmTable; image?: string; score?: string } | null {
  const c = captionBody(s, people); if (!c) return null;
  const score = scoreLine(s); return score ? { ...c, score } : c;
}
function captionBody(s: SharedStore, people: Person[]): { title: string; big: string; lines: string[]; table?: FmTable; image?: string } | null {
  const x = metaOf(s); if (!x) return null;
  const { g, m } = x; const P = `g.${g.round}.`; const get = <T = any,>(k: string) => s.get<T>(P + k); // eslint-disable-line @typescript-eslint/no-explicit-any
  const name = (id: string) => people.find((p) => p.identity === id)?.name ?? 'Someone';
  const game = GAMES.find((q) => q.id === g.id)!;
  const rev = !!get('revealed');
  switch (g.id) {
    case 'imposter': {
      const votes = s.under<string>(P + 'vote.');
      const vLine = Object.entries(votes).map(([id, target]) => `${name(id)} → ${name(target)}`).join(' · ');
      return {
        title: game.name,
        big: m.phase === 'reveal' ? `${name(m.imp)} was the imposter` : `Category: ${m.cat}`,
        lines: m.phase === 'reveal' ? [`The word was ${m.word}`, ...(vLine ? [vLine] : [])] : [`Round ${(get<number>('cr') ?? 0) + 1} of 3`],
      };
    }
    case 'imposter-question': {
      const ans = s.under<string>(P + 'ans.'); const shown = s.under<boolean>(P + 'shown.');
      const qOut = m.phase === 'question' || m.phase === 'vote' || m.phase === 'reveal';
      const lines = Object.entries(ans).filter(([id]) => qOut || shown[id]).map(([id, a]) => `${name(id)}: ${a}`);
      return { title: game.name, big: m.phase === 'answer' ? 'Answering privately…' : qOut ? m.q : 'What was the question?', lines: lines.concat(m.phase === 'reveal' ? [`Imposter: ${name(m.imp)} (“${m.iq}”)`] : []) };
    }
    case 'tier-list': {
      const pl = s.under<string>(P + 'tier.'); const all = [...m.items, ...Object.values(s.under<string>(P + 'add.'))];
      return { title: `${game.name}: ${m.topic}`, big: '', lines: ['S', 'A', 'B', 'C', 'D', 'F'].map((t) => `${t}  ${all.filter((it: string) => pl[slug(it)] === t).join(' · ')}`) };
    }
    case 'fast-money': return m.phase === 'ask'
      ? { title: game.name, big: `Question ${m.i + 1} of ${m.qs.length}`, lines: [`${name(m.asker)} is asking — guessers can’t hear`] }
      : { title: game.name, big: '', lines: [], table: fmTable(s, P, m, name) };
    case 'fifteen': {
      const f = f15State(s, P, m, people.map((p) => p.identity));
      const curCat = !f.done ? f.g.cats[f.cat] : null;
      const menu = curCat ? [`${curCat.name}: ` + curCat.items.map((it, ii) => `${f.takenBy(f.cat, ii) ? '×' : ''}${it} $${ii + 1}`).join(' · ')] : [];
      const builds = f.players.map((id) => `${name(id)} ($${f.spent(id)}): ${f.build(id).map((ii, ci) => (ii === null ? null : `${f.g.cats[ci].items[ii]} $${ii + 1}`)).filter(Boolean).join(' · ') || '—'}`);
      return { title: `$15 to ${f.g.goal}`, big: f.done ? 'Who pulled it off?' : `${curCat?.name ?? ''} · ${f.turn ? `${name(f.turn)}’s pick` : ''}`, lines: [...menu, ...builds] };
    }
    case 'fast-money-mod': case 'rare-air': {
      const pl = fmmPlayers(m); const cur = pl[m.turn ?? 0];
      if (m.phase === 'play') {
        const qi = s.get<number>(P + `q.${cur}`) ?? 0;
        return { title: game.name, big: `${name(cur)} is answering`, lines: [`Question ${qi + 1} of ${m.qs.length}: ${m.qs[qi]?.q ?? ''}`, 'Answers revealed at the end'] };
      }
      return { title: game.name, big: '', lines: [], table: fmmTable(s, P, m, name) };
    }
    case 'auction-draft': {
      const bp = auctionBidders(m, people.map((p) => p.identity));
      const a = auctionState(s, P, m, bp);
      const lists = people.filter((p) => bp.includes(p.identity)).map((p) => `${name(p.identity)} ($${a.left(p.identity)} left): ${a.items(p.identity).map((w) => `${w.item} $${w.price}`).join(' · ') || '—'}`);
      const big = a.cur != null ? `Up for auction: ${m.pool[a.cur]}` : a.last ? `${name(a.last.by)} got ${a.last.item} for $${a.last.price}` : m.cat;
      const sealed = a.cur != null && m.blind ? [`Sealed bids in: ${Object.keys(a.sealed).length}/${a.bidders.length}`] : [];
      return { title: `${game.name}: ${m.cat}${m.blind ? ' (blind)' : ''}`, big, lines: [...sealed, ...lists] };
    }
    case 'snake-draft': {
      const picks = s.under<{ by: string; text: string }>(P + 'pick.');
      const n = Object.keys(picks).length; const total = m.rounds * m.order.length;
      const roundIdx = Math.floor(n / m.order.length); const pos = n % m.order.length;
      const turn = m.order[roundIdx % 2 === 0 ? pos : m.order.length - 1 - pos];
      const lists = (m.order as string[]).map((id) => `${name(id)}: ${Object.values(picks).filter((p) => p.by === id).map((p) => p.text).join(' · ') || '—'}`);
      return { title: `${game.name}: ${m.cat}`, big: n < total ? `${name(turn)}’s pick (Round ${roundIdx + 1}/${m.rounds})` : 'Draft complete — Best list?', lines: lists };
    }
    case 'trivia': return { title: game.name, big: m.q, lines: rev ? [m.a, ...Object.entries(s.under<string>(P + 'guess.')).map(([id, v]) => `${name(id)}: ${v}`)] : [] };
    case 'guess-who-what': {
      const sec = s.under<string>(P + 's.'); const queue = s.get<string[]>(P + 'queue') ?? null;
      const t = s.get<number>(P + 'turn') ?? 0; const cur = queue?.[t];
      if (!queue || !cur) return { title: game.name, big: !queue ? 'Everyone’s picking a secret' : 'All guessed!', lines: [] };
      const qCount = s.get<number>(P + `qc.${cur}`) ?? 0;
      return { title: game.name, big: s.get(P + `rev.${cur}`) ? `${name(cur)}’s was: ${sec[cur]}` : `Guess ${name(cur)}’s person or thing`, lines: [qCount ? `Questions asked: ${qCount}` : 'Ask yes or no questions'] };
    }
    case 'blind-ranking': {
      const mode = m.mode === 'tiers' ? 'tiers' : 'slots';
      const items = (m.items as string[]).slice(0, mode === 'slots' ? 5 : 8);
      const shown = s.get<number>(P + 'shown') ?? 0;
      const fmt = (id: string) => {
        const r = s.under<string>(`${P}t.${id}.`);
        const slots = mode === 'slots' ? ['1', '2', '3', '4', '5'] : TIERS;
        return slots.map((t) => `${mode === 'slots' ? '#' : ''}${t}: ${Object.entries(r).filter(([, v]) => v === t).map(([k]) => items[Number(k)]).join(', ') || '—'}`).join('  ');
      };
      return { title: `${game.name}: ${m.topic}`, big: items[shown] ?? 'Final rankings', lines: people.map((p) => `${name(p.identity)}  ${fmt(p.identity)}`) };
    }
    case 'family-feud': {
      const f = feudState(s, P, m, people.map((p) => p.identity));
      const board = (m.survey as Survey).answers.map((x, i) => `${i + 1}. ${f.rev[String(i)] ? `${x.a} — ${x.n}` : '________'}`);
      return { title: game.name, big: m.survey.q, lines: [...board, f.players.map((id) => `${name(id)} ${f.score(id)}${'✗'.repeat(f.strikes(id))}`).join(' · ')] };
    }
    case 'fifth-grader': {
      const f = fifthState(s, P, m, people.map((p) => p.identity));
      const q = f.cur != null ? (m.board as Q5[])[f.cur] : null;
      const scores = people.map((p) => `${name(p.identity)} ${f.score(p.identity)}`).join(' · ');
      if (!q) return { title: game.name, big: f.done ? 'Final scores' : `${name(f.picker)} is picking`, lines: [scores] };
      return { title: `${game.name} · ${GRADE[q.grade]} grade ${q.subject}`, big: q.q, lines: [...(f.revealed(f.cur!) ? [`Answer: ${q.a}`] : []), scores] };
    }
    case 'guess-the-price': return { title: game.name, big: m.item, lines: rev ? [`$${m.price.toLocaleString()}`, ...Object.entries(s.under<string>(P + 'guess.')).map(([id, v]) => `${name(id)}: $${v}`)] : [], image: m.wiki ? imageUrl(m.wiki) : undefined };
    case 'most-likely-to': {
      const votes = s.under<string>(P + 'vote.');
      return { title: game.name, big: m.prompt, lines: rev ? Object.entries(votes).map(([id, target]) => `${name(id)} → ${name(target)}`) : [] };
    }
    case 'red-green-flag': {
      const votes = s.under<string>(P + 'vote.');
      return { title: game.name, big: m.prompt, lines: rev ? [Object.entries(votes).map(([id, c]) => `${name(id)}: ${c === 'red' ? '🚩 Red' : '🟩 Green'}`).join(' · ')] : [] };
    }
    case 'thermostat': case 'thermostat-questions': {
      const guesses = s.under<string>(P + 'guess.');
      return { title: game.name, big: rev ? `The number was ${m.n}` : `${name(m.holder)} has a secret 1–10 number`, lines: rev ? Object.entries(guesses).map(([id, v]) => `${name(id)}: ${v}`) : [] };
    }
    case 'higher-lower': {
      const i = s.get<number>(P + 'i') ?? 0; const turnIdx = s.get<number>(P + 'turn') ?? 0;
      const turn = m.order[turnIdx % m.order.length];
      return { title: `${game.name}${m.pack ? `: ${m.pack}` : ''}`, big: `${m.items[i].name}: ${fmtHL(m.items[i].value, m.unit, m.prefix)}`, lines: [`vs ${m.items[i + 1]?.name ?? 'Finished!'}`, `${name(turn)}’s turn`] };
    }
    case 'name-3-in-5': {
      const k = s.get<number>(P + 'k') ?? 0; const co = s.get<number>(P + 'co') ?? 0;
      const turn = m.order[k % m.order.length]; const cat = m.cats[(k + co) % m.cats.length];
      const endsAt = s.get<number>(P + 'endsAt'); const score = s.under<number>(P + 'score.');
      return { title: game.name, big: endsAt ? `Name 3: ${cat}` : `${name(turn)} is up`, lines: [endsAt ? '5 seconds!' : 'Waiting for timer', people.map((p) => `${p.name} ${score[p.identity] ?? 0}`).join('  ')] };
    }
    case 'guess-the-sound': return { title: game.name, big: rev ? `Sound: ${m.sound}` : `Listen to ${name(m.maker)}…`, lines: rev ? Object.entries(s.under<string>(P + 'guess.')).map(([id, v]) => `${name(id)}: ${v}`) : ['Camera hidden from guessers'] };
    case 'tell-me-without': return { title: game.name, big: rev ? `Word: ${m.word}` : `${name(m.describer)} is describing`, lines: [`Twist: ${m.twist}`] };
    case 'wavelength': {
      const clue = s.get<string>(P + 'clue');
      return { title: game.name, big: `${m.left}  ↔  ${m.right}`, lines: [...(clue ? [`Clue: “${clue}”`] : [`${name(m.psychic)} is giving a clue`]), ...(rev ? [`Target: ${m.target}%`] : [])] };
    }
    case 'bracket': {
      const w = s.under<string>(P + 'w.');
      const pair = (mi: number): [string, string] => mi < 4 ? [m.items[mi * 2], m.items[mi * 2 + 1]] : mi === 4 ? [w['0'], w['1']] : mi === 5 ? [w['2'], w['3']] : [w['4'], w['5']];
      const cur = [0, 1, 2, 3, 4, 5, 6].find((i) => !w[String(i)]);
      if (cur === undefined) return { title: `${game.name}: ${m.title}`, big: `🏆 ${w['6']}`, lines: ['Champion'] };
      const [a, b] = pair(cur);
      return { title: `${game.name}: ${m.title}`, big: `${a}  vs  ${b}`, lines: [cur < 4 ? `Quarterfinal ${cur + 1}` : cur < 6 ? `Semifinal ${cur - 3}` : 'Championship Final'] };
    }
    case 'two-truths': {
      const cards = s.get<{ text: string; lie: boolean }[]>(P + 'cards');
      if (!cards) return { title: game.name, big: `${name(m.speaker)} is writing`, lines: [] };
      const lieIdx = cards.findIndex((c) => c.lie);
      return { title: `${game.name}: ${name(m.speaker)}`, big: rev ? `Lie: ${['A', 'B', 'C'][lieIdx]}` : 'Spot the lie', lines: cards.map((c, i) => `${['A', 'B', 'C'][i]}. ${c.text}`) };
    }
    case 'hot-take': {
      const votes = s.under<string>(P + 'vote.');
      return { title: game.name, big: m.take, lines: rev ? Object.entries(votes).map(([id, v]) => `${name(id)}: ${v}`) : [] };
    }
    case 'secret-number': {
      const cracked = s.under<string>(P + 'rev.');
      const nums: Record<string, number> = m.nums ?? {};
      const lines = people.map((p) => `${p.name}: ${cracked[p.identity] ? nums[p.identity] : '???'}`);
      return { title: `${game.name} (1 to ${m.max ?? 100})`, big: 'Ask questions to crack the number', lines };
    }
    default: return { title: game.name, big: '', lines: [] };
  }
}

/** "Build your own": the host types a theme and /api/generate writes the options (they can edit them after). */
async function generate<T>(kind: 'auction' | 'fifteen', theme: string): Promise<T> {
  const r = await fetch('/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, theme }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'Couldn’t generate options');
  return j as T;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const TIERS = ['S', 'A', 'B', 'C', 'D', 'F'];
const TIER_COLORS = ['#FF6B6B', '#FFA94D', '#FFD43B', '#69DB7C', '#4DABF7', '#CC5DE8'];
const SLOTS5 = ['1', '2', '3', '4', '5'];
const SLOT_COLORS = ['#FFD60A', '#FF9F1C', '#35C2F2', '#A78BFA', '#FF5D8F'];
const THERMO_COLORS = ['#0284C7', '#0EA5E9', '#14B8A6', '#22C55E', '#84CC16', '#EAB308', '#F59E0B', '#F97316', '#EF4444', '#E11D48'];
const PRICE_BG = ['rgba(148,163,184,.18)', 'rgba(52,211,153,.18)', 'rgba(56,189,248,.18)', 'rgba(167,139,250,.2)', 'rgba(251,191,36,.24)'];
const PRICE_FG = ['#CBD5E1', '#6EE7B7', '#7DD3FC', '#DDD6FE', '#FDE68A'];
const GRADE_COLORS: Record<number, string> = { 1: '#4ADE80', 2: '#2DD4BF', 3: '#38BDF8', 4: '#A78BFA', 5: '#FBBF24' };

const GAME_THEME: Record<GameId, string> = {
  'rare-air': 'ocean',
  'fast-money-mod': 'show', 'fast-money': 'show', 'family-feud': 'show',
  'fifteen': 'money', 'guess-the-price': 'money',
  'auction-draft': 'auction',
  'thermostat': 'heat', 'thermostat-questions': 'heat', 'red-green-flag': 'heat',
  'imposter': 'mystery', 'imposter-question': 'mystery', 'guess-who-what': 'mystery', 'guess-the-sound': 'mystery', 'tell-me-without': 'mystery',
  'fifth-grader': 'classroom',
  'higher-lower': 'duel', 'blind-ranking': 'duel', 'tier-list': 'duel', 'snake-draft': 'duel', 'name-3-in-5': 'duel', 'trivia': 'duel', 'most-likely-to': 'duel',
  'wavelength': 'wavelength', 'bracket': 'bracket', 'two-truths': 'noir', 'hot-take': 'heat', 'secret-number': 'mystery',
};

function rarityBadge(pts: number | null) {
  if (pts === null || pts <= 0) return null;
  if (pts >= 85) return { label: 'RARE AIR', cls: 'r-mythic' };
  if (pts >= 60) return { label: 'DEEP CUT', cls: 'r-deep' };
  if (pts >= 35) return { label: 'RARE', cls: 'r-rare' };
  return { label: 'COMMON', cls: 'r-common' };
}

function Timer({ endsAt, totalMs, compact }: { endsAt?: number; totalMs?: number; compact?: boolean }) {
  const [, tick] = useState(0);
  const [initLeft] = useState(() => (endsAt ? Math.max(1000, endsAt - Date.now()) : 5000));
  useEffect(() => { if (!endsAt) return; const t = setInterval(() => tick((n) => n + 1), 100); return () => clearInterval(t); }, [endsAt]);
  if (!endsAt) return null;
  const remMs = Math.max(0, endsAt - Date.now());
  const left = Math.ceil(remMs / 1000);
  const span = totalMs ?? initLeft;
  const frac = Math.min(1, Math.max(0, remMs / Math.max(1000, span)));
  const r = 38; const circ = 2 * Math.PI * r;
  const urgent = left > 0 && left <= 5;
  const stroke = left === 0 ? '#E5484D' : urgent ? '#F5B942' : '#3DD68C';
  return (
    <div className={`gb-ring${left === 0 ? ' zero' : urgent ? ' urgent' : ''}${compact ? ' compact' : ''}`}>
      <svg viewBox="0 0 88 88">
        <circle cx="44" cy="44" r={r} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="6" />
        <circle cx="44" cy="44" r={r} fill="none" stroke={stroke} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)} style={{ transition: 'stroke-dashoffset .1s linear, stroke .2s' }} />
      </svg>
      <span className="gb-ring-num">{left === 0 ? 'TIME' : left}</span>
    </div>
  );
}

const Big = ({ children }: { children: React.ReactNode }) => <div className="gb-big">{children}</div>;
const Good = ({ children }: { children: React.ReactNode }) => <div className="gb-reveal">{children}</div>;
const Row = ({ children }: { children: React.ReactNode }) => <div className="gb-row">{children}</div>;

/** Private card shown only to the authorized player, with an optional tap-to-hide privacy shield. */
function Secret({ children, label = 'Private', hideable = false }: { children: React.ReactNode; label?: string; hideable?: boolean }) {
  const [hidden, setHidden] = useState(false);
  return (
    <div className="gb-secret">
      <div className="gb-secret-head">
        <span>{label}</span>
        {hideable && (
          <button type="button" className="gb-mini-btn" onClick={() => setHidden((h) => !h)} title={hidden ? 'Show' : 'Hide'}>
            <Icon name={hidden ? 'eye' : 'eyeOff'} size={13} />{hidden ? 'Show' : 'Hide'}
          </button>
        )}
      </div>
      <div className="gb-secret-body">{hidden ? <span className="muted">Hidden</span> : children}</div>
    </div>
  );
}

/** Soundproof booth card for waiting players in Fast Money / Rare Air: never leaks questions or clock. */
function BoothCard({ activeName, nextLabel }: { activeName: string; nextLabel?: string }) {
  return (
    <div className="gb-booth">
      <div className="gb-booth-badge"><Icon name="shield" size={14} />Soundproof</div>
      <Big>{activeName} is up</Big>
      {nextLabel && <span className="muted" style={{ fontSize: 13 }}>{nextLabel}</span>}
    </div>
  );
}

/** Color-coded lock-in status bar so nobody asks "who are we waiting on?" on the mic. */
function ReadyBar({ people, me, isReady }: { people: Person[]; me: string; isReady: (id: string) => boolean }) {
  return (
    <div className="gb-ready">
      {people.map((p) => {
        const done = isReady(p.identity);
        return (
          <span key={p.identity} className={`gb-ready-chip${done ? ' done' : ''}`}>
            <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
            <span>{p.identity === me ? 'You' : p.name}</span>
            <span className="gb-ready-state">{done ? '✓' : '…'}</span>
          </span>
        );
      })}
    </div>
  );
}

/** Inline moderator picker shown before a moderated round starts so anyone can host without restarting. */
/** Inline host picker: optionally includes "None" (all play) so 2P and 3P games can toggle moderator mode. */
function ModPicker({ people, modId, me, allowNone, label = 'Host', onPick }: {
  people: Person[]; modId: string | null; me: string; allowNone?: boolean; label?: string; onPick: (id: string | null) => void;
}) {
  return (
    <div className="gb-modbar">
      <span className="muted" style={{ fontSize: 12, marginRight: 4 }}>{label}</span>
      {allowNone && (
        <button type="button" className="gb-chip-btn" aria-pressed={modId === null} onClick={() => onPick(null)}>
          All play
        </button>
      )}
      {people.map((p) => (
        <button key={p.identity} type="button" className="gb-chip-btn" aria-pressed={modId === p.identity} onClick={() => onPick(p.identity)}>
          <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
          {p.identity === me ? 'You' : p.name}
        </button>
      ))}
    </div>
  );
}

/** Optional-moderator resolver for Family Feud, $15, and Auction Draft (works for both 2P and 3P). */
const resolveMod = (m: M, who: string[]): string | null => {
  if (who.length < 2) return null;
  if (m.mod === null) return null;
  if (typeof m.mod === 'string' && who.includes(m.mod)) return m.mod;
  return who.length >= 3 && m.host && who.includes(m.host) ? m.host : null;
};

export function GameBoard({ store, me, people, isHost, layout, onToggleLayout }: {
  store: SharedStore; me: string; people: Person[]; isHost: boolean;
  layout?: 'board' | 'spotlight'; onToggleLayout?: () => void;
}) {
  const [text, setText] = useState('');
  const [showRules, setShowRules] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [customTopic, setCustomTopic] = useState<string | null>(null);
  const [customItems, setCustomItems] = useState('');
  const [dragTier, setDragTier] = useState<string | null>(null);
  const x = metaOf(store);
  useEffect(() => { setShowHint(false); setShowRules(false); setCustomTopic(null); setCustomItems(''); }, [x?.g.round]);
  if (!x) return null;
  const { g, m } = x;
  const game = GAMES.find((q) => q.id === g.id)!;
  const P = `g.${g.round}.`;
  const get = <T = any,>(k: string) => store.get<T>(P + k); // eslint-disable-line @typescript-eslint/no-explicit-any
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const setM = (patch: M) => store.set(P + 'm', { ...m, ...patch });
  const under = <T = string,>(k: string) => store.under<T>(P + k);
  const who = ids(people);
  const name = (id: string) => people.find((p) => p.identity === id)?.name ?? 'Someone';
  const you = (id: string) => (id === me ? 'You' : name(id));
  const others = people.filter((p) => p.identity !== me);
  // The host is whoever pressed Play (or was swapped in); falls back to room creator if host left.
  const amHost = m.host && who.includes(m.host) ? m.host === me : isHost;
  const nextHost = () => {
    const curHost = resolveMod(m, who) ?? m.host;
    const idx = who.indexOf(curHost);
    return who[(idx + 1 + who.length) % Math.max(1, who.length)] ?? me;
  };
  const again = (newHost?: string) => startGame(store, g.id, people, {
    host: newHost ?? m.host ?? me,
    ...(newHost ? { mod: newHost } : m.mod !== undefined ? { mod: m.mod } : {}),
    ...(g.id === 'auction-draft' ? { blind: !!m.blind } : {}),
    ...(g.id === 'blind-ranking' ? { mode: m.mode ?? 'slots' } : {}),
  });
  const revealed = !!get('revealed');
  const reveal = () => set({ revealed: true });
  const Again = <button className="btn btn-primary" onClick={() => again()}>Next round</button>;

  const VotePeople = ({ k, among }: { k: string; among?: Person[] }) => <Vote people={among ?? people} mine={get(`${k}.${me}`)} onVote={(id) => set({ [`${k}.${me}`]: id })} />;
  const tally = (k: string) => { const t: Record<string, number> = {}; for (const v of Object.values(under(k + '.'))) t[v] = (t[v] ?? 0) + 1; return t; };
  const voted = (k: string) => Object.keys(under(k + '.')).length;
  const voteBreakdown = (k: string) => Object.entries(under<string>(k + '.')).map(([voter, target]) => `${name(voter)} → ${name(target)}`).join(' · ');
  const Answer = ({ k, placeholder, numeric }: { k: string; placeholder: string; numeric?: boolean }) =>
    <AnswerBox key={P + k} cur={get<string>(`${k}.${me}`)} placeholder={placeholder} numeric={numeric} onLock={(v) => set({ [`${k}.${me}`]: v })} />;
  const Answers = ({ k }: { k: string }) => (
    <div className="gb-answers">
      {Object.entries(under(k + '.')).map(([id, a]) => (
        <div key={id} className="gb-answer-row">
          <span className="host-dot" style={{ background: hostColor(name(id), id) }} />
          <strong>{you(id)}</strong>
          <span className="gb-answer-val">{String(a)}</span>
        </div>
      ))}
    </div>
  );

  let body: React.ReactNode;
  let winners: string[] | null = null;
  const impWin = () => {
    const t = tally('vote'); const top = Math.max(0, ...Object.values(t));
    const lead = Object.keys(t).filter((id) => t[id] === top);
    return top > 0 && lead.length === 1 && lead[0] === m.imp ? who.filter((id) => id !== m.imp) : [m.imp];
  };

  switch (g.id) {
    case 'imposter': {
      const order: string[] = (m.order ?? who).filter((id: string) => who.includes(id));
      const cr = get<number>('cr') ?? 0;
      const allVoted = voted('vote') >= who.length;
      if (m.phase === 'reveal') winners = impWin();
      const hint = C.IMPOSTER_HINTS[m.word];
      body = (<>
        {m.phase !== 'reveal' && (m.imp === me
          ? <Secret hideable label="Your role">
              <div>Imposter</div>
              {hint && (showHint
                ? <div className="muted" style={{ fontSize: 14, marginTop: 6 }}>Hint: <strong style={{ color: 'var(--text)' }}>{hint}</strong></div>
                : <button type="button" className="btn" style={{ minHeight: 30, fontSize: 12, marginTop: 8 }} onClick={() => setShowHint(true)}>Show hint</button>)}
            </Secret>
          : <Secret hideable label="Secret word">{m.word}</Secret>)}
        <Big>{m.cat}</Big>
        {m.phase === 'clues' && (<>
          <span className="muted" style={{ fontSize: 13 }}>Round {cr + 1} of 3, order: {order.map(you).join(', ')}</span>
          <Row>
            {cr < 2 && <button className="btn" onClick={() => set({ cr: cr + 1 })}>Round {cr + 2}</button>}
            <button className="btn btn-primary" onClick={() => setM({ phase: 'vote' })}>Vote</button>
          </Row>
        </>)}
        {m.phase === 'vote' && (<>
          <span className="muted" style={{ fontSize: 14 }}>Who is the imposter?</span>
          {VotePeople({ k: 'vote', among: others.length ? others : people })}
          <ReadyBar people={people} me={me} isReady={(id) => get(`vote.${id}`) !== undefined} />
          {allVoted ? <button className="btn btn-primary" onClick={() => setM({ phase: 'reveal' })}>Reveal</button>
            : amHost && voted('vote') > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={() => setM({ phase: 'reveal' })}>Reveal early</button>}
        </>)}
        {m.phase === 'reveal' && (<>
          <Good>{name(m.imp)} was the imposter ({m.word})</Good>
          {voted('vote') > 0 && <span className="muted" style={{ fontSize: 13 }}>{voteBreakdown('vote')}</span>}
          {Again}
        </>)}
      </>); break;
    }

    case 'imposter-question': {
      const answered = voted('ans'); const ans = under('ans.'); const shown = under<boolean>('shown.');
      const allAnswered = answered >= who.length;
      const allShown = Object.keys(ans).length > 0 && Object.keys(ans).every((id) => shown[id]);
      const reader: string = m.reader && who.includes(m.reader) ? m.reader : (who.find((w) => w !== m.imp) ?? m.imp);
      const qOut = m.phase === 'question' || m.phase === 'vote' || m.phase === 'reveal';
      const allVoted = voted('vote') >= who.length;
      if (m.phase === 'reveal') winners = impWin();
      body = (<>
        {m.phase === 'answer' && (<>
          <Secret hideable label="Question">{m.imp === me ? m.iq : m.q}</Secret>
          {Answer({ k: 'ans', placeholder: 'Answer' })}
          <ReadyBar people={people} me={me} isReady={(id) => ans[id] !== undefined} />
          {allAnswered
            ? <button className="btn btn-primary" onClick={() => setM({ phase: 'answers' })}>Reveal</button>
            : amHost && answered > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={() => setM({ phase: 'answers' })}>Reveal early</button>}
        </>)}
        {m.phase === 'answers' && (<>
          <Big>Answers</Big>
          <div className="gb-answers" style={{ minWidth: 300 }}>
            {people.map((p) => { const a = ans[p.identity]; return (
              <div key={p.identity} className="gb-answer-row" style={{ justifyContent: 'space-between' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
                  <strong>{p.identity === me ? 'You' : p.name}</strong>
                </span>
                {a === undefined ? <span className="muted">None</span>
                  : shown[p.identity] ? <span className="gb-answer-val">{a}</span>
                  : p.identity === me ? <button className="btn btn-primary" style={{ minHeight: 30 }} onClick={() => set({ [`shown.${me}`]: true })}>Reveal</button>
                  : <span className="muted">Hidden</span>}
              </div>); })}
          </div>
          {!allShown && amHost && <button className="btn btn-ghost" style={{ fontSize: 12 }} onClick={() => set(Object.fromEntries(Object.keys(ans).map((id) => [`shown.${id}`, true])))}>Reveal all</button>}
          {allShown && (reader === me
            ? <><Secret label="Read aloud">{m.q}</Secret><button className="btn btn-primary" onClick={() => setM({ phase: 'question' })}>Show question</button></>
            : <span className="muted" style={{ fontSize: 13 }}>{name(reader)} is reading</span>)}
        </>)}
        {qOut && (<><Big>{m.q}</Big>{Answers({ k: 'ans' })}</>)}
        {m.phase === 'question' && <button className="btn btn-primary" onClick={() => setM({ phase: 'vote' })}>Vote</button>}
        {m.phase === 'vote' && (<>
          {VotePeople({ k: 'vote', among: others.length ? others : people })}
          <ReadyBar people={people} me={me} isReady={(id) => get(`vote.${id}`) !== undefined} />
          {allVoted ? <button className="btn btn-primary" onClick={() => setM({ phase: 'reveal' })}>Reveal</button>
            : amHost && voted('vote') > 0 && <button className="btn btn-ghost" style={{ fontSize: 12 }} onClick={() => setM({ phase: 'reveal' })}>Reveal early</button>}
        </>)}
        {m.phase === 'reveal' && (<>
          <Good>{name(m.imp)} was the imposter</Good>
          <span className="muted" style={{ fontSize: 14 }}>Their question: “{m.iq}”</span>
          {voted('vote') > 0 && <span className="muted" style={{ fontSize: 13 }}>{voteBreakdown('vote')}</span>}
          {Again}
        </>)}
      </>); break;
    }

    case 'tier-list': {
      const pl = under('tier.'); const extra = Object.values(under('add.')); const all: string[] = [...m.items, ...extra];
      const sel = get<string>(`sel.${me}`);
      const selPlaced = sel ? !!pl[slug(sel)] : false;
      body = (<>
        <Big>{m.topic}</Big>
        {customTopic !== null && (
          <form onSubmit={(e) => {
            e.preventDefault();
            const items = customItems.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
            if (!customTopic.trim() || items.length < 2) return;
            startGame(store, 'tier-list', people, { host: m.host, topic: customTopic.trim(), items });
            setCustomTopic(null); setCustomItems('');
          }} className="gb-subcard" style={{ width: '100%', maxWidth: 520 }}>
            <input className="input" placeholder="Topic (e.g. Best Pixar movies)" value={customTopic} onChange={(e) => setCustomTopic(e.target.value)} style={{ width: '100%' }} />
            <textarea className="input" rows={3} placeholder="Items separated by commas" value={customItems} onChange={(e) => setCustomItems(e.target.value)} style={{ width: '100%', padding: '10px 14px' }} />
            <Row><button className="btn btn-primary" style={{ minHeight: 36 }}>Use this list</button><button type="button" className="btn" style={{ minHeight: 36 }} onClick={() => setCustomTopic(null)}>Cancel</button></Row>
          </form>
        )}
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {TIERS.map((t, i) => (
            <div key={t}
              className={`tier-row${dragTier === t ? ' over' : ''}`}
              onClick={() => sel && set({ [`tier.${slug(sel)}`]: t, [`sel.${me}`]: null })}
              onDragOver={(e) => { e.preventDefault(); setDragTier(t); }}
              onDragLeave={() => setDragTier((d) => (d === t ? null : d))}
              onDrop={(e) => { e.preventDefault(); const it = e.dataTransfer.getData('text/plain'); setDragTier(null); if (it) set({ [`tier.${slug(it)}`]: t, [`sel.${me}`]: null }); }}
              style={{ cursor: sel ? 'pointer' : 'default', outline: sel ? '1px dashed var(--accent)' : undefined }}>
              <span style={{ width: 46, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 16, borderRadius: '10px 0 0 10px', color: '#08090C', background: TIER_COLORS[i] }}>{t}</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 8px', alignItems: 'center', flex: 1, minWidth: 0 }}>
                {all.filter((it) => pl[slug(it)] === t).map((it) => (
                  <span key={it} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', it)}
                    onClick={(e) => { e.stopPropagation(); set({ [`sel.${me}`]: sel === it ? null : it }); }}
                    style={{ padding: '5px 11px', borderRadius: 8, fontSize: 13, fontWeight: 600, background: sel === it ? '#F4F5F7' : 'var(--panel-3)', color: sel === it ? '#08090C' : 'var(--text)', cursor: 'grab' }}>
                    {it}
                  </span>
                ))}
              </div>
            </div>))}
        </div>
        <Row>
          {all.filter((it) => !pl[slug(it)]).map((it) => (
            <button key={it} draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', it)}
              className="btn" style={{ minHeight: 34, fontSize: 13, cursor: 'grab', background: sel === it ? '#F4F5F7' : undefined, color: sel === it ? '#08090C' : undefined }}
              onClick={() => set({ [`sel.${me}`]: sel === it ? null : it })}>{it}</button>
          ))}
        </Row>
        {selPlaced && <button className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => set({ [`tier.${slug(sel!)}`]: null, [`sel.${me}`]: null })}>Unplace</button>}
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { set({ [`add.${Date.now()}`]: text.trim() }); setText(''); } }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <input className="input" placeholder="Add item" value={text} onChange={(e) => setText(e.target.value)} style={{ width: 200, minHeight: 38 }} /><button className="btn" style={{ minHeight: 38 }}>Add</button>
          <button type="button" className="btn" style={{ minHeight: 38 }} onClick={() => setCustomTopic(customTopic === null ? '' : null)}>Custom</button>
          <button type="button" className="btn" style={{ minHeight: 38 }} onClick={() => again()}>New</button>
        </form>
      </>); break;
    }

    case 'fast-money': {
      if (m.phase === 'reveal') winners = fmWinners(fmTable(store, P, m, name), m.guessers ?? []);
      body = <FastMoney store={store} P={P} m={m} me={me} people={people} name={name} answer={(k, ph) => Answer({ k, placeholder: ph })} />; break;
    }

    case 'fifteen': {
      winners = f15Winners(store, P, m, who);
      body = <Fifteen store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={again} nextHost={nextHost} />; break;
    }

    case 'fast-money-mod': case 'rare-air': {
      if (m.phase === 'results') winners = fmmWinners(fmmTable(store, P, m, name), fmmPlayers(m), !!m.rare);
      body = <ModFastMoney store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={again} nextHost={nextHost} />; break;
    }

    case 'blind-ranking': {
      // Classic #1–#5 (1 item per slot!) or S–F tiers; wait for everyone to place before advancing.
      const mode: 'slots' | 'tiers' = m.mode === 'tiers' ? 'tiers' : 'slots';
      const items = (m.items as string[]).slice(0, mode === 'slots' ? 5 : 8);
      const shown = get<number>('shown') ?? 0; const item = items[shown] as string | undefined;
      const slots = mode === 'slots' ? SLOTS5 : TIERS;
      const colors = mode === 'slots' ? SLOT_COLORS : TIER_COLORS;
      const mine = under<string>(`t.${me}.`);
      const placedCur = item !== undefined && mine[String(shown)] !== undefined;
      const anyPlacedEver = people.some((p) => Object.keys(under<string>(`t.${p.identity}.`)).length > 0);
      const placedBy = people.filter((p) => item !== undefined && get(`t.${p.identity}.${shown}`) !== undefined).length;
      const allPlaced = placedBy >= people.length;
      const usedSlots = new Set(Object.values(mine));
      body = (<>
        <Big>{m.topic}</Big>
        {!anyPlacedEver && shown === 0 && (
          <div className="gb-modbar">
            <button className="gb-chip-btn" aria-pressed={mode === 'slots'} onClick={() => setM({ mode: 'slots' })}>1 to 5</button>
            <button className="gb-chip-btn" aria-pressed={mode === 'tiers'} onClick={() => setM({ mode: 'tiers' })}>S to F</button>
          </div>
        )}
        {item !== undefined ? (<>
          <span className="muted" style={{ fontSize: 13 }}>{shown + 1} of {items.length}</span>
          <Secret label="Rank this">{item}</Secret>
          {!placedCur ? (
            <Row>{slots.map((t, i) => {
              const taken = mode === 'slots' && usedSlots.has(t);
              return (
                <button key={t} className="btn" disabled={taken}
                  style={{ minWidth: 50, fontWeight: 700, background: taken ? 'var(--panel-2)' : colors[i], color: taken ? 'var(--muted)' : '#08090C', borderColor: 'transparent' }}
                  onClick={() => set({ [`t.${me}.${shown}`]: t })}>
                  {mode === 'slots' ? `#${t}` : t}
                </button>);
            })}</Row>
          ) : <span className="muted" style={{ fontSize: 13 }}>Locked in {mode === 'slots' ? `#${mine[String(shown)]}` : mine[String(shown)]}</span>}
          <ReadyBar people={people} me={me} isReady={(id) => get(`t.${id}.${shown}`) !== undefined} />
          {allPlaced
            ? <button className="btn btn-primary" onClick={() => set({ shown: shown + 1 })}>{shown + 1 < items.length ? 'Next' : 'Finish'}</button>
            : amHost && placedBy > 0 && <button className="btn btn-ghost" style={{ fontSize: 12 }} onClick={() => set({ shown: shown + 1 })}>Skip waiting</button>}
        </>) : <Good>Final rankings</Good>}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, people.length)}, minmax(0, 1fr))`, gap: 10, width: '100%' }}>
          {people.map((p) => { const r = under<string>(`t.${p.identity}.`); return (
            <div key={p.identity} className="gb-player-card">
              <div className="gb-player-head">
                <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
                <strong>{p.identity === me ? 'You' : p.name}</strong>
              </div>
              {slots.map((t, i) => (
                <div key={t} style={{ display: 'flex', gap: 6, alignItems: 'stretch', minHeight: 30, borderRadius: 7, background: 'var(--panel)' }}>
                  <span style={{ width: 32, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13, borderRadius: '7px 0 0 7px', color: '#111', background: colors[i] }}>{mode === 'slots' ? `#${t}` : t}</span>
                  <span style={{ fontSize: 13, alignSelf: 'center', textAlign: 'left', padding: '2px 6px' }}>{Object.entries(r).filter(([, v]) => v === t).map(([k]) => items[Number(k)]).join(' · ')}</span>
                </div>))}
            </div>); })}
        </div>
        {item === undefined && Again}
      </>); break;
    }

    case 'auction-draft': {
      const bp = auctionBidders(m, who);
      const a = auctionState(store, P, m, bp);
      const mod = resolveMod(m, who);
      body = (<>
        <Auction store={store} P={P} m={m} me={me} people={people} name={name} amHost={amHost} setM={setM} />
        {a.done && (<>
          {bp.length > 1 ? (<>
            {VotePeople({ k: 'vote', among: people.filter((p) => bp.includes(p.identity)) })}
            {voted('vote') > 0 && <span className="muted" style={{ fontSize: 13 }}>{Object.entries(tally('vote')).map(([id, n]) => `${name(id)} ${n}`).join(', ')}</span>}
          </>) : <Good>Done</Good>}
          <Row>
            {Again}
            {mod && <button className="btn" onClick={() => again(nextHost())}>Swap host</button>}
          </Row>
        </>)}
      </>); break;
    }

    case 'snake-draft': {
      const picks = under<{ by: string; text: string }>('pick.');
      const pickEntries = Object.entries(picks).sort(([a], [b]) => a.localeCompare(b));
      const n = pickEntries.length; const total = m.rounds * m.order.length;
      const roundIdx = Math.floor(n / m.order.length); const pos = n % m.order.length;
      const turn = m.order[roundIdx % 2 === 0 ? pos : m.order.length - 1 - pos];
      const existingNorms = new Set(pickEntries.map(([, p]) => norm(p.text)));
      const dupErr = text.trim() && existingNorms.has(norm(text));
      const voteTally = tally('vote');
      const topVotes = Math.max(0, ...Object.values(voteTally));
      if (n >= total && topVotes > 0 && voted('vote') >= who.length) {
        const lead = Object.keys(voteTally).filter((id) => voteTally[id] === topVotes);
        if (lead.length === 1) winners = lead;
      }
      body = (<>
        <Big>{m.cat}</Big>
        {n === 0 && (
          <form onSubmit={(e) => { e.preventDefault(); if (customTopic?.trim()) { setM({ cat: customTopic.trim() }); setCustomTopic(null); } }} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
            {customTopic === null
              ? <button type="button" className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setCustomTopic(m.cat)}>Custom topic…</button>
              : <><input className="input" style={{ minHeight: 34, width: 260 }} value={customTopic} onChange={(e) => setCustomTopic(e.target.value)} placeholder="Draft topic" /><button className="btn btn-primary" style={{ minHeight: 34 }}>Set</button></>}
          </form>
        )}
        {n < total ? (turn === me
          ? <form onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim() || dupErr) return;
              set({ [`pick.${String(n).padStart(3, '0')}`]: { by: me, text: text.trim() } }); setText('');
            }} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" autoFocus placeholder="Your pick" value={text} onChange={(e) => setText(e.target.value)} />
                <button className="btn btn-primary" disabled={!!dupErr || !text.trim()}>Pick</button>
              </div>
              {dupErr && <span style={{ color: 'var(--rec)', fontSize: 13 }}>Already drafted</span>}
            </form>
          : <div className="gb-turn-pill"><span className="host-dot" style={{ background: hostColor(name(turn), turn) }} />{name(turn)} is picking · Round {roundIdx + 1} of {m.rounds}</div>
        ) : <Good>Draft complete</Good>}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, m.order.length)}, minmax(0, 1fr))`, gap: 10, width: '100%' }}>
          {m.order.map((id: string) => (<div key={id} className="gb-player-card" style={{ borderColor: id === turn && n < total ? hostColor(name(id), id) : undefined }}>
            <div className="gb-player-head">
              <span className="host-dot" style={{ background: hostColor(name(id), id) }} />
              <strong>{you(id)}</strong>
            </div>
            {pickEntries.filter(([, p]) => p.by === id).map(([k, p], i) => <div key={k} style={{ fontSize: 14, textAlign: 'left' }}><span className="muted">{i + 1}.</span> {p.text}</div>)}
          </div>))}
        </div>
        {n > 0 && amHost && n < total && (
          <button className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => set({ [`pick.${pickEntries[n - 1][0]}`]: null })}>Undo last pick</button>
        )}
        {n >= total && (<>
          <span>Who drafted the best list?</span>
          {VotePeople({ k: 'vote' })}
          {voted('vote') > 0 && <span className="muted" style={{ fontSize: 14 }}>{Object.entries(voteTally).map(([id, cnt]) => `${name(id)} ${cnt}`).join(' · ')}</span>}
          {Again}
        </>)}
      </>); break;
    }

    case 'most-likely-to': {
      const t = tally('vote'); const allVoted = voted('vote') >= who.length;
      body = (<>
        <Big>{m.prompt}</Big>
        {VotePeople({ k: 'vote' })}
        <ReadyBar people={people} me={me} isReady={(id) => get(`vote.${id}`) !== undefined} />
        {revealed
          ? <><Good>{Object.entries(t).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${name(id)} (${n})`).join(' · ') || 'No votes'}</Good><span className="muted" style={{ fontSize: 14 }}>{voteBreakdown('vote')}</span></>
          : allVoted ? <button className="btn btn-primary" onClick={reveal}>Reveal votes</button>
          : amHost && voted('vote') > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={reveal}>Reveal early ({voted('vote')}/{who.length})</button>}
        {Again}
      </>); break;
    }

    case 'red-green-flag': {
      const mine = get(`vote.${me}`); const t = tally('vote'); const allVoted = voted('vote') >= who.length;
      const debateEnds = get<number>('debateEnds');
      const isSplit = !!(t.red && t.green);
      body = (<>
        <Big>{m.prompt}</Big>
        <Row>{(['red', 'green'] as const).map((c) => (
          <button key={c} className={`flag-btn ${c}${mine === c ? ' picked' : ''}`} onClick={() => set({ [`vote.${me}`]: c })}>
            <span style={{ fontSize: 22 }}>{c === 'red' ? '🚩' : '🟩'}</span>
            <span>{c === 'red' ? 'Red flag' : 'Green flag'}</span>
          </button>))}</Row>
        <ReadyBar people={people} me={me} isReady={(id) => get(`vote.${id}`) !== undefined} />
        {revealed ? (<>
          <Good>{Object.entries(under('vote.')).map(([id, c]) => `${name(id)}: ${c === 'red' ? 'Red' : 'Green'}`).join(', ')}{isSplit ? ' (Split)' : ' (Unanimous)'}</Good>
          {isSplit && (debateEnds ? <Timer endsAt={debateEnds} totalMs={30_000} compact /> : <button className="btn" onClick={() => set({ debateEnds: Date.now() + 30_000 })}>30s debate</button>)}
        </>) : allVoted ? <button className="btn btn-primary" onClick={reveal}>Reveal</button>
          : amHost && voted('vote') > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={reveal}>Reveal early</button>}
        {Again}
      </>); break;
    }

    case 'higher-lower': {
      const i = get<number>('i') ?? 0; const turnIdx = get<number>('turn') ?? 0; const turn = m.order[turnIdx % m.order.length];
      const a = m.items[i], b = m.items[i + 1]; const last = get<{ ok: boolean; v: number }>('last');
      const streak = get<number>(`streak.${turn}`) ?? 0; const best = under<number>('best.');
      const guess = (hi: boolean) => {
        const ok = hi ? b.value >= a.value : b.value <= a.value;
        const s = ok ? streak + 1 : 0;
        set({ i: i + 1, last: { ok, v: b.value }, [`streak.${turn}`]: s, [`best.${turn}`]: Math.max(best[turn] ?? 0, ok ? s : streak), ...(ok ? {} : { turn: turnIdx + 1 }) });
      };
      if (!b) {
        const top = Math.max(0, ...people.map((p) => best[p.identity] ?? 0));
        if (top > 0) winners = people.filter((p) => (best[p.identity] ?? 0) === top).map((p) => p.identity);
      }
      body = (<>
        {i === 0 && (
          <div className="gb-modbar">
            {C.HIGHER_LOWER_PACKS.map((pk) => (
              <button key={pk.name} className="gb-chip-btn" aria-pressed={m.pack === pk.name}
                onClick={() => setM({ pack: pk.name, unit: pk.unit, prefix: pk.prefix ?? '', items: C.shuffle(pk.items) })}>{pk.name}</button>
            ))}
          </div>
        )}
        {last && <span className="chip" style={{ color: last.ok ? 'var(--good)' : 'var(--rec)' }}>{last.ok ? 'Correct' : 'Wrong'}: {m.items[i].name} ({fmtHL(last.v, m.unit, m.prefix)})</span>}
        {b ? (<>
          <div className="gb-vs-grid">
            <div className="gb-vs-card"><span className="muted" style={{ fontSize: 12 }}>KNOWN</span><strong>{a.name}</strong><span className="gb-vs-val">{fmtHL(a.value, m.unit, m.prefix)}</span></div>
            <div className="gb-vs-badge">VS</div>
            <div className="gb-vs-card accent"><span className="muted" style={{ fontSize: 12 }}>HIGHER OR LOWER?</span><strong>{b.name}</strong><span className="gb-vs-val">???</span></div>
          </div>
          {turn === me || people.length === 1
            ? <Row>
                <button className="btn" style={{ minWidth: 130, background: 'rgba(16,185,129,.2)', borderColor: 'rgba(52,211,153,.5)', color: '#A7F3D0', fontWeight: 700 }} onClick={() => guess(true)}>▲ Higher</button>
                <button className="btn" style={{ minWidth: 130, background: 'rgba(229,72,77,.2)', borderColor: 'rgba(244,63,94,.5)', color: '#FDA4AF', fontWeight: 700 }} onClick={() => guess(false)}>▼ Lower</button>
              </Row>
            : <div className="gb-turn-pill"><span className="host-dot" style={{ background: hostColor(name(turn), turn) }} />{name(turn)}’s turn {streak > 0 ? `🔥 ${streak}` : ''}</div>}
        </>) : <Good>Game over</Good>}
        <span className="muted" style={{ fontSize: 13 }}>Best streaks: {people.map((p) => `${you(p.identity)} ${best[p.identity] ?? 0}`).join(' · ')}</span>
        {!b && Again}
      </>); break;
    }

    case 'family-feud': {
      const f = feudState(store, P, m, who); winners = feudWinners(f);
      body = (<>
        <FamilyFeud store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} />
        {f.over && <Row>{Again}{f.host && <button className="btn" onClick={() => again(nextHost())}>Swap host</button>}</Row>}
      </>); break;
    }

    case 'fifth-grader': {
      const f = fifthState(store, P, m, who); winners = fifthWinners(f, who);
      body = (<><FifthGrader store={store} P={P} m={m} me={me} people={people} name={name} amHost={amHost} />{f.done && Again}</>); break;
    }

    case 'trivia': {
      const guesses = under('guess.');
      const allIn = people.length <= 1 || Object.keys(guesses).length >= who.length;
      const closest = () => {
        if (m.n === undefined) return null;
        const g2 = Object.entries(guesses).map(([id, v]) => [id, Math.abs(parseFloat(String(v).replace(/[^0-9.-]/g, '')) - m.n)] as const).filter(([, d]) => !Number.isNaN(d)).sort((x2, y) => x2[1] - y[1]);
        if (!g2.length) return null;
        const best = g2[0][1];
        return g2.filter(([, d]) => d === best).map(([id]) => id);
      };
      const w = revealed ? closest() : null; if (w?.length) winners = w;
      body = (<>
        <Big>{m.q}</Big>
        {people.length > 1 && !revealed && Answer({ k: 'guess', placeholder: 'Your guess', numeric: m.n !== undefined })}
        {people.length > 1 && !revealed && <ReadyBar people={people} me={me} isReady={(id) => guesses[id] !== undefined} />}
        {revealed && (<>
          <Good>{m.a}</Good>
          {Answers({ k: 'guess' })}
          {w?.length ? <span>Closest: <strong>{w.map(name).join(' & ')}</strong></span> : null}
        </>)}
        <Row>
          {!revealed && (allIn ? <button className="btn btn-primary" onClick={reveal}>Reveal answer</button>
            : amHost && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={reveal}>Reveal early</button>)}
          <button className="btn" onClick={() => again()}>Next question</button>
        </Row>
      </>); break;
    }

    case 'thermostat': case 'thermostat-questions': {
      const holder = m.holder === me;
      const guessers = people.filter((p) => p.identity !== m.holder);
      const guesses = under('guess.');
      const myGuess = guesses[me] ? Number(guesses[me]) : null;
      const allIn = guessers.every((p) => guesses[p.identity] !== undefined);
      const closest = () => {
        const g2 = Object.entries(guesses).map(([id, v]) => [id, Math.abs(Number(v) - m.n)] as const).filter(([, d]) => !Number.isNaN(d)).sort((a, b) => a[1] - b[1]);
        if (!g2.length) return null;
        const best = g2[0][1]; return g2.filter(([, d]) => d === best).map(([id]) => id);
      };
      const w = revealed ? closest() : null; if (w?.length) winners = w;
      body = (<>
        <Big>{holder ? 'Your thermostat' : `${name(m.holder)}’s thermostat`}</Big>
        {g.id === 'thermostat-questions' && <Row>{m.prompts.map((p: string) => <span key={p} className="chip">{p}</span>)}</Row>}
        <div className="thermo-wrap">
          <div className="thermo-bar">
            {Array.from({ length: 10 }, (_, idx) => {
              const num = idx + 1;
              const isTarget = (holder || revealed) && m.n === num;
              const isPicked = !holder && myGuess === num;
              const pinsHere = revealed ? Object.entries(guesses).filter(([, v]) => Number(v) === num).map(([id]) => id) : [];
              const dimmed = (holder && !revealed && m.n !== num) || (!holder && !revealed && myGuess !== null && myGuess !== num);
              return (
                <button key={num} type="button" disabled={holder || revealed || myGuess !== null}
                  onClick={() => set({ [`guess.${me}`]: String(num) })}
                  className={`thermo-num${isPicked ? ' selected' : ''}${isTarget ? ' target' : ''}`}
                  style={{ background: THERMO_COLORS[idx], opacity: dimmed ? 0.28 : 1 }}>
                  {num}
                  {pinsHere.length > 0 && (
                    <span className="thermo-pins">
                      {pinsHere.map((id) => <span key={id} className="thermo-pin" title={name(id)} style={{ background: hostColor(name(id), id) }} />)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }} className="muted">
            <span>1 Cold</span><span>10 Max</span>
          </div>
        </div>
        {!revealed && guessers.length > 0 && <ReadyBar people={guessers} me={me} isReady={(id) => guesses[id] !== undefined} />}
        {revealed ? (<>
          <Good>{m.n}{w?.length ? ` (${w.map(name).join(' & ')})` : ''}</Good>
          {Answers({ k: 'guess' })}
        </>) : (holder || !who.includes(m.holder)) && (
          <button className={allIn ? 'btn btn-primary' : 'btn'} onClick={reveal}>Reveal</button>
        )}
        {Again}
      </>); break;
    }

    case 'name-3-in-5': {
      const k = get<number>('k') ?? 0;
      const co = get<number>('co') ?? 0;
      const ord: string[] = (m.order ?? who).filter((id: string) => who.includes(id));
      const order = ord.length ? ord : who;
      const turn = order[k % order.length];
      const mod = order.length > 1 ? order[(k + 1) % order.length] : turn;
      const cat = m.cats[(k + co) % m.cats.length];
      const endsAt = get<number>('endsAt');
      const score = under<number>('score.');
      const myTurn = turn === me;
      const amMod = order.length > 1 && (mod === me || (!myTurn && !who.includes(mod)));
      const canJudge = !!endsAt && (order.length === 1 || amMod);
      const nextTurn = (won: boolean) => {
        set({ ...(won ? { [`score.${turn}`]: (score[turn] ?? 0) + 1 } : {}), k: k + 1, endsAt: null });
      };
      body = (<>
        <div className="gb-turn-pill">
          <span className="host-dot" style={{ background: hostColor(name(turn), turn) }} />
          {myTurn ? 'Your turn' : `${name(turn)}’s turn`}
          {order.length > 1 && <span className="muted" style={{ fontWeight: 400 }}>Host: {you(mod)}</span>}
        </div>
        {endsAt ? (
          <>
            <Big>Name 3: {cat}</Big>
            <Timer endsAt={endsAt} totalMs={5000} />
          </>
        ) : order.length === 1 ? (
          <>
            <Secret label="Name 3 in 5s">Ready?</Secret>
            <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 5000 })}>Start 5s</button>
          </>
        ) : myTurn ? (
          <Secret label="Name 3 in 5s">Listen to {name(mod)}</Secret>
        ) : (
          <>
            <Secret label={amMod ? 'Read aloud, then start 5s' : 'Up next'}>
              Name 3: {cat}
            </Secret>
            {amMod && (
              <Row>
                <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 5000 })}>Start 5s</button>
                <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={() => set({ co: co + 1 })}>Skip prompt</button>
              </Row>
            )}
          </>
        )}
        {canJudge && (
          <Row>
            <button className="btn btn-primary" onClick={() => nextTurn(true)}>Point ✓</button>
            <button className="btn" onClick={() => nextTurn(false)}>Missed ✗</button>
          </Row>
        )}
        <span className="muted" style={{ fontSize: 13 }}>{people.map((p) => `${you(p.identity)} ${score[p.identity] ?? 0}`).join('  ')}</span>
      </>); break;
    }

    case 'guess-who-what': {
      const sec = under('s.'); const order = ((m.order ?? []) as string[]).filter((id) => who.includes(id));
      const ready = order.filter((id) => sec[id]);
      const queue = get<string[]>('queue') ?? null;
      const t = get<number>('turn') ?? 0; const cur = queue?.[t]; const rev = !!(cur && get(`rev.${cur}`));
      const gone = !!cur && !who.includes(cur);
      const qCount = cur ? (get<number>(`qc.${cur}`) ?? 0) : 0;
      const allReady = ready.length >= who.length;
      body = !queue ? (<>
        <Big>Secret person or thing</Big>
        {Answer({ k: 's', placeholder: 'Person or thing' })}
        <ReadyBar people={people} me={me} isReady={(id) => !!sec[id]} />
        <button className={allReady ? 'btn btn-primary' : 'btn'} disabled={ready.length < 1} onClick={() => set({ queue: ready, turn: 0 })}>
          {allReady ? 'Start' : `Start (${ready.length}/${who.length})`}
        </button>
      </>) : !cur ? (<><Good>Done</Good>{Again}</>) : (<>
        <span className="muted" style={{ fontSize: 13 }}>{t + 1} / {queue.length}{qCount ? `  Q${qCount}` : ''}</span>
        {cur === me ? (<>
          <Big>Your turn</Big>
          {!rev && <Secret hideable label="Secret">{sec[cur]}</Secret>}
          {!rev && <Row><button className="btn" onClick={() => set({ [`qc.${cur}`]: qCount + 1 })}>+1 Q</button><button className="btn btn-primary" onClick={() => set({ [`rev.${cur}`]: true })}>Reveal</button></Row>}
        </>) : (<>
          <Big>Guess {name(cur)}</Big>
          {!rev && gone && <button className="btn" onClick={() => set({ [`rev.${cur}`]: true })}>Reveal</button>}
        </>)}
        {rev && <Good>{sec[cur]}{qCount ? ` (${qCount} Q)` : ''}</Good>}
        {(rev || gone) && <button className="btn btn-primary" onClick={() => set({ turn: t + 1 })}>{t + 1 < queue.length ? `Next: ${name(queue[t + 1])}` : 'Finish'}</button>}
      </>); break;
    }

    case 'guess-the-sound': {
      const maker = m.maker === me; const endsAt = get<number>('endsAt');
      const guessers = people.filter((p) => p.identity !== m.maker);
      const guesses = under('guess.');
      const allIn = guessers.every((p) => guesses[p.identity] !== undefined);
      body = (<>
        {maker ? <Secret hideable label="Camera hidden">{m.sound}</Secret> : <Big>Listen to {name(m.maker)}</Big>}
        {endsAt ? <Timer endsAt={endsAt} totalMs={3000} /> : maker && <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 3000 })}>Go (3s)</button>}
        {!maker && !revealed && Answer({ k: 'guess', placeholder: 'What was it?' })}
        {!revealed && guessers.length > 0 && <ReadyBar people={guessers} me={me} isReady={(id) => guesses[id] !== undefined} />}
        {revealed ? <><Good>{m.sound}</Good>{Answers({ k: 'guess' })}</>
          : (maker || !who.includes(m.maker)) && <button className={allIn ? 'btn btn-primary' : 'btn'} onClick={reveal}>Reveal</button>}
        {Again}
      </>); break;
    }

    case 'tell-me-without': {
      const d = m.describer === me; const endsAt = get<number>('endsAt');
      body = (<>
        <div className="gb-turn-pill">{m.twist}</div>
        {d ? <Secret hideable label="Describe">{m.word}</Secret> : <Big>{name(m.describer)} is describing</Big>}
        {endsAt ? <Timer endsAt={endsAt} totalMs={60000} /> : (d || amHost) && <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 60000 })}>Start 60s</button>}
        {revealed ? <Good>{m.word}</Good>
          : (d || !who.includes(m.describer)) && <button className="btn btn-primary" onClick={reveal}>Reveal</button>}
        {Again}
      </>); break;
    }

    case 'guess-the-price': {
      const guesses = under('guess.');
      const allIn = Object.keys(guesses).length >= who.length;
      const parsed = Object.entries(guesses).map(([id, v]) => [id, parseFloat(String(v).replace(/[^0-9.]/g, ''))] as const).filter(([, n]) => !Number.isNaN(n));
      const valid = parsed.filter(([, n]) => n <= m.price).sort((a, b) => b[1] - a[1]);
      const bestBid = valid[0]?.[1];
      const winIds = bestBid !== undefined ? valid.filter(([, n]) => n === bestBid).map(([id]) => id) : [];
      if (revealed) winners = winIds;
      body = (<>
        {m.wiki && <ItemPhoto q={m.wiki} />}
        <Big>{m.item}</Big>
        {!revealed && Answer({ k: 'guess', placeholder: '$', numeric: true })}
        {!revealed && <ReadyBar people={people} me={me} isReady={(id) => guesses[id] !== undefined} />}
        {revealed ? (<>
          <Good>${m.price.toLocaleString()}</Good>
          {Answers({ k: 'guess' })}
          <span>{winIds.length ? <>Closest without going over: <strong>{winIds.map(name).join(' & ')}</strong></> : 'Everyone went over!'}</span>
        </>) : allIn ? <button className="btn btn-primary" onClick={reveal}>Reveal price</button>
          : amHost && Object.keys(guesses).length > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={reveal}>Reveal early ({Object.keys(guesses).length}/{who.length})</button>}
        {Again}
      </>); break;
    }

    case 'wavelength': {
      const guesses = under<number>('g.');
      if (revealed) {
        const scored = Object.entries(guesses).map(([id, v]) => [id, wlScore(v, m.target)] as const).sort((a, b) => b[1] - a[1]);
        const top = scored[0]?.[1] ?? 0;
        if (top > 0) winners = scored.filter(([, s2]) => s2 === top).map(([id]) => id);
      }
      body = <Wavelength store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} revealed={revealed} onReveal={reveal} onNext={() => {
        const nx = who[(who.indexOf(m.psychic) + 1 + who.length) % Math.max(1, who.length)];
        startGame(store, 'wavelength', people, { host: m.host, psychic: nx });
      }} />; break;
    }

    case 'bracket': {
      body = <Bracket store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={() => again()} />; break;
    }

    case 'two-truths': {
      const cards = get<{ text: string; lie: boolean }[]>('cards') ?? null;
      const votes = under<number>('v.');
      if (revealed && cards) {
        const lieIdx = cards.findIndex((c) => c.lie);
        const caught = Object.entries(votes).filter(([, idx]) => idx === lieIdx).map(([id]) => id);
        winners = caught.length ? caught : [m.speaker];
      }
      body = <TwoTruths store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} revealed={revealed} onReveal={reveal} onNext={() => {
        const nx = who[(who.indexOf(m.speaker) + 1 + who.length) % Math.max(1, who.length)];
        startGame(store, 'two-truths', people, { host: m.host, speaker: nx });
      }} />; break;
    }

    case 'hot-take': {
      body = <HotTake store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} revealed={revealed} onReveal={reveal} amHost={amHost} again={() => again()} />; break;
    }

    case 'secret-number': {
      const cracked = under<string>('rev.');
      const byGuessers = Object.values(cracked).filter((by) => by && by !== 'self');
      if (byGuessers.length) winners = [...new Set(byGuessers)];
      body = <SecretNumber store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={() => startGame(store, 'secret-number', people, { host: m.host, max: m.max ?? 100, nums: Object.fromEntries(who.map((id) => [id, 1 + Math.floor(Math.random() * (m.max ?? 100))])) })} />; break;
    }
  }

  return (
    <div className="gb-wrap" data-theme={GAME_THEME[g.id]}>
      <div className="gb-header">
        <span className="gb-title">{game.name}</span>
        <button type="button" className="gb-icon-mini" aria-pressed={showRules} title="Show rules" onClick={() => setShowRules((v) => !v)}>
          <Icon name="help" size={15} />
        </button>
        {onToggleLayout && (
          <button type="button" className="gb-icon-mini" title={layout === 'spotlight' ? 'Switch to Board view' : 'Switch to Camera Spotlight view'} onClick={onToggleLayout}>
            <Icon name={layout === 'spotlight' ? 'board' : 'spotlight'} size={15} />
          </button>
        )}
        <span style={{ flex: 1 }} />
        <Scoreboard store={store} people={people} compact />
        <button className="gb-icon-mini danger" aria-label="End game" title="End game" onClick={() => endGame(store)}>
          <Icon name="close" size={15} />
        </button>
      </div>
      {showRules && <div className="gb-rules-box">{rulesFor(game, people.length)}</div>}
      <div className="gb-body">{body}</div>
      <RoundWinner key={g.round} store={store} round={g.round} people={people} suggested={winners} />
    </div>
  );
}

function Vote({ people, mine, onVote }: { people: Person[]; mine?: string; onVote: (id: string) => void }) {
  return <Row>{people.map((p) => (
    <button key={p.identity} className="btn" aria-pressed={mine === p.identity}
      style={{ background: mine === p.identity ? 'var(--accent)' : undefined, color: mine === p.identity ? 'var(--bg)' : undefined, fontWeight: mine === p.identity ? 700 : 500 }}
      onClick={() => onVote(p.identity)}>
      <span className="host-dot" style={{ background: mine === p.identity ? 'var(--bg)' : hostColor(p.name, p.identity) }} />
      {p.isLocal ? 'Me' : p.name}
    </button>
  ))}</Row>;
}

function AnswerBox({ cur, placeholder, numeric, onLock }: { cur?: string; placeholder: string; numeric?: boolean; onLock: (v: string) => void }) {
  const [v, setV] = useState('');
  if (cur !== undefined && cur !== null) return <span className="chip" style={{ color: 'var(--good)', borderColor: 'rgba(52,211,153,.35)' }}>✓ Locked in: <strong style={{ color: 'var(--text)' }}>{cur}</strong></span>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onLock(v.trim()); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
      <input className="input" autoFocus inputMode={numeric ? 'decimal' : undefined} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} style={{ width: 250 }} />
      <button className="btn btn-primary" disabled={!v.trim()}>Lock in</button>
    </form>);
}

/* ---------------- Family Feud (G25) ---------------- */

const feudHost = (m: M, who: string[]): string | null => resolveMod(m, who);
function feudState(s: SharedStore, P: string, m: M, who: string[]) {
  const host = feudHost(m, who); const players = who.filter((id) => id !== host);
  const sv = m.survey as Survey;
  const rev = s.under<string>(P + 'rev.');
  const strikes = (id: string) => s.get<number>(P + `x.${id}`) ?? 0;
  const score = (id: string) => sv.answers.reduce((a, x, i) => a + (rev[String(i)] === id ? x.n : 0), 0);
  const alive = players.filter((id) => strikes(id) < 3);
  const t = s.get<number>(P + 't') ?? 0;
  const turn = alive.length ? alive[t % alive.length] : null;
  const over = !!s.get(P + 'end') || !alive.length || sv.answers.every((_, i) => rev[String(i)]);
  const last = s.get<{ by: string; guess: string; hit: number } | null>(P + 'last') ?? null;
  return { host, players, rev, strikes, score, alive, t, turn, over, last };
}

function FamilyFeud({ store, P, m, me, people, name, setM }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; setM: (patch: M) => void;
}) {
  const [guess, setGuess] = useState('');
  const who = people.map((p) => p.identity);
  const f = feudState(store, P, m, who);
  const sv = m.survey as Survey;
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const amHost = f.host === me;
  const untouched = !Object.keys(f.rev).length && f.players.every((id) => f.strikes(id) === 0);
  // Keep turn on a hit (classic Feud momentum); pass turn on a miss. Host/players can also switch manually.
  const hit = (i: number, by: string, g: string) => set({ [`rev.${i}`]: by, last: { by, guess: g, hit: i } });
  const miss = (by: string, g: string) => set({ [`x.${by}`]: f.strikes(by) + 1, t: f.t + 1, last: { by, guess: g, hit: -1 } });
  const submit = () => {
    const g = guess.trim(); if (!g || f.turn !== me) return; setGuess('');
    const i = matchAnswer(g, sv);
    if (i >= 0 && !f.rev[String(i)]) hit(i, me, g); else miss(me, g);
  };
  const winners = feudWinners(f); const top = Math.max(0, ...f.players.map(f.score));
  return (<>
    <Big>{sv.q}</Big>
    {who.length >= 2 && untouched && <ModPicker people={people} modId={f.host} me={me} allowNone onPick={(id) => setM({ mod: id })} />}
    <div className="feud-board">
      {sv.answers.map((x, i) => { const by = f.rev[String(i)]; const shown = !!by || f.over; const canFlip = amHost && !by && !f.over;
        return (
          <button key={i} disabled={!canFlip} onClick={() => f.turn && hit(i, f.turn, x.a)} title={canFlip ? `Flip for ${f.turn ? name(f.turn) : ''}` : undefined}
            className={`btn-wrap feud-tile${shown ? ' flipped' : ''}`}
            style={{ cursor: canFlip ? 'pointer' : 'default', opacity: f.over && !by ? 0.6 : 1 }}>
            {shown ? <><span>{x.a}{by && by !== 'host' && <span style={{ fontWeight: 500, fontSize: 11, opacity: 0.8 }}> ({name(by)})</span>}</span><span className="feud-pts">{x.n}</span></>
              : amHost ? <><span style={{ opacity: 0.55, fontWeight: 500 }}>{i + 1}. {x.a}</span><span style={{ opacity: 0.55, flex: 'none' }}>{x.n}</span></>
              : <span className="feud-oval">{i + 1}</span>}
          </button>); })}
    </div>
    {f.last && <span className="chip" style={{ color: f.last.hit >= 0 ? 'var(--good)' : 'var(--rec)' }}>{name(f.last.by)}: “{f.last.guess}” {f.last.hit >= 0 ? `(#${f.last.hit + 1})` : '(Strike)'}</span>}
    {!f.over && f.turn && (f.turn === me
      ? <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <input className="input" placeholder="Your answer" value={guess} onChange={(e) => setGuess(e.target.value)} autoFocus style={{ width: 230 }} /><button className="btn btn-primary">Guess</button>
        </form>
      : <div className="gb-turn-pill"><span className="host-dot" style={{ background: hostColor(name(f.turn), f.turn) }} />{name(f.turn)}’s turn</div>)}
    {!f.over && (amHost ? (
      <Row>
        {f.turn && <button className="btn" onClick={() => miss(f.turn!, '(spoken)')}>Strike</button>}
        {f.players.length > 1 && <button className="btn" onClick={() => set({ t: f.t + 1 })}>Switch</button>}
        <button className="btn" onClick={() => set({ end: true })}>Reveal</button>
      </Row>
    ) : !f.host && (
      <Row>
        {f.last && f.last.hit < 0 && f.strikes(f.last.by) > 0 && (
          <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 30 }} onClick={() => set({ [`x.${f.last!.by}`]: Math.max(0, f.strikes(f.last!.by) - 1), last: null })}>Undo strike</button>
        )}
        <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 30 }} onClick={() => set({ t: f.t + 1 })}>Switch</button>
        <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 30 }} onClick={() => set({ end: true })}>Reveal</button>
      </Row>
    ))}
    <div className="gb-ready">
      {f.players.map((id) => { const xCount = f.strikes(id); return (
        <span key={id} className="gb-ready-chip" style={{ color: 'var(--text)' }}>
          <span className="host-dot" style={{ background: hostColor(name(id), id) }} />
          <strong>{id === me ? 'You' : name(id)}</strong>
          <span>{f.score(id)}</span>
          <span className="feud-strikes">{[0, 1, 2].map((k) => <span key={k} className={`feud-x${k < xCount ? ' lit' : ''}`}>✗</span>)}</span>
        </span>
      ); })}
    </div>
    {f.over && <Good>{winners?.length ? `${winners.map(name).join(' & ')} win${winners.length > 1 ? '' : 's'} with ${top}` : 'Nobody scored'}</Good>}
  </>);
}
function feudWinners(f: ReturnType<typeof feudState>) { const top = Math.max(0, ...f.players.map(f.score)); return f.over && top > 0 ? f.players.filter((id) => f.score(id) === top) : null; }
function fifthWinners(f: ReturnType<typeof fifthState>, who: string[]) { const top = Math.max(0, ...who.map(f.score)); return f.done && top > 0 ? who.filter((id) => f.score(id) === top) : null; }

/* ---------------- Are You Smarter Than a 5th Grader? (G26) ---------------- */

const GRADE: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th' };
function fifthState(s: SharedStore, P: string, m: M, who: string[]) {
  const board = m.board as Q5[];
  const cur = s.get<number | null>(P + 'cur') ?? null;
  const revealed = (i: number) => !!s.get(P + `rev.${i}`);
  const ans = (i: number) => s.under<string>(P + `ans.${i}.`);
  const right = (i: number, id: string) => { const o = s.get<boolean | null>(P + `ok.${i}.${id}`); return o ?? isRight(ans(i)[id], board[i]); };
  const score = (id: string) => board.reduce((a, q, i) => a + (revealed(i) && right(i, id) ? q.grade : 0), 0);
  const n = s.get<number>(P + 'n') ?? 0;
  const picker = who[n % Math.max(1, who.length)];
  const done = board.every((_, i) => revealed(i)) && cur == null;
  return { board, cur, revealed, ans, right, score, picker, n, done };
}

function FifthGrader({ store, P, m, me, people, name, amHost }: { store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; amHost: boolean }) {
  const [draft, setDraft] = useState('');
  const who = people.map((p) => p.identity);
  const f = fifthState(store, P, m, who);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const get = <T,>(k: string) => store.get<T>(P + k);
  const cur = f.cur; const q = cur != null ? f.board[cur] : null;
  const answers = cur != null ? f.ans(cur) : {};
  const mine = answers[me];
  const peek = get<{ i: number; of: string } | null>(`peek.${me}`) ?? null;
  const copied = get<{ i: number; of: string } | number | null>(`copy.${me}`);
  const lockedOthers = people.filter((p) => p.identity !== me && answers[p.identity] !== undefined);
  const allIn = who.every((id) => answers[id] !== undefined);
  const winners = fifthWinners(f, who); const top = Math.max(0, ...who.map(f.score));
  const scores = (
    <div className="gb-ready">
      {people.map((p) => (
        <span key={p.identity} className="gb-ready-chip">
          <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
          <strong>{p.identity === me ? 'You' : p.name}</strong> {f.score(p.identity)} pts
        </span>
      ))}
    </div>
  );
  // Broadcast any Peek or Copy used on the current question so the whole table can roast them!
  const cheatsThisQ = cur == null ? [] : people.flatMap((p) => {
    const out: string[] = [];
    const pk = get<{ i: number; of: string } | null>(`peek.${p.identity}`);
    if (pk?.i === cur) out.push(`👀 ${p.identity === me ? 'You' : p.name} peeked at ${name(pk.of)}!`);
    const cp = get<{ i: number; of: string } | number | null>(`copy.${p.identity}`);
    const cpIdx = typeof cp === 'number' ? cp : cp?.i;
    const cpOf = typeof cp === 'object' && cp ? cp.of : null;
    if (cpIdx === cur) out.push(`📋 ${p.identity === me ? 'You' : p.name} copied${cpOf ? ` ${name(cpOf)}` : ''}!`);
    return out;
  });

  if (!q) {
    return (<>
      {f.done ? <Big>Final scores</Big> : <Big>{f.picker === me ? 'Pick a grade' : `${name(f.picker)} is picking`}</Big>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, width: '100%', maxWidth: 540 }}>
        {f.board.map((b, i) => { const used = f.revealed(i); const canPick = !used && (f.picker === me || people.length === 1);
          return (
            <button key={i} className="btn btn-wrap" disabled={!canPick} onClick={() => { set({ cur: i, n: f.n + 1 }); setDraft(''); }}
              style={{ minHeight: 52, justifyContent: 'space-between', display: 'flex', opacity: used ? 0.3 : 1, textDecoration: used ? 'line-through' : 'none', padding: '8px 14px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span className="grade-badge" style={{ background: GRADE_COLORS[b.grade] }}>{GRADE[b.grade]}</span><strong>{b.subject}</strong></span>
              <span className="muted" style={{ fontSize: 12, fontWeight: 700 }}>{b.grade} pt{b.grade > 1 ? 's' : ''}</span>
            </button>); })}
      </div>
      {scores}
      {f.done && <Good>{winners?.length ? `${winners.map(name).join(' & ')} won (${top} pts)` : 'Nobody scored'}</Good>}
    </>);
  }
  if (!f.revealed(cur!)) {
    return (<>
      <span className="chip">{GRADE[q.grade]} Grade {q.subject} · {q.grade} pt{q.grade > 1 ? 's' : ''}</span>
      <Big>{q.q}</Big>
      {cheatsThisQ.length > 0 && <div className="gb-alert">{cheatsThisQ.join(' · ')}</div>}
      {mine !== undefined ? <span className="chip" style={{ color: 'var(--good)' }}>✓ Locked in: <strong style={{ color: 'var(--text)' }}>{mine}</strong></span>
        : <form onSubmit={(e) => { e.preventDefault(); const v = draft.trim(); if (v) { set({ [`ans.${cur}.${me}`]: v }); setDraft(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <input className="input" autoFocus placeholder="Your answer" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ width: 220 }} /><button className="btn btn-primary" disabled={!draft.trim()}>Lock in</button>
          </form>}
      {peek && peek.i === cur && answers[peek.of] !== undefined && <Secret label="Your Peek">{name(peek.of)} wrote: “{answers[peek.of]}”</Secret>}
      {mine === undefined && people.length > 1 && (<Row>
        {!peek && lockedOthers.map((p) => <button key={'p' + p.identity} className="btn" onClick={() => set({ [`peek.${me}`]: { i: cur, of: p.identity } })}>👀 Peek {p.name}</button>)}
        {copied == null && lockedOthers.map((p) => <button key={'c' + p.identity} className="btn" onClick={() => set({ [`copy.${me}`]: { i: cur, of: p.identity }, [`ans.${cur}.${me}`]: answers[p.identity] })}>📋 Copy {p.name}</button>)}
      </Row>)}
      <ReadyBar people={people} me={me} isReady={(id) => answers[id] !== undefined} />
      {allIn ? <button className="btn btn-primary" onClick={() => set({ [`rev.${cur}`]: true })}>Reveal answer</button>
        : amHost && Object.keys(answers).length > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={() => set({ [`rev.${cur}`]: true })}>Reveal early</button>}
    </>);
  }
  return (<>
    <span className="chip">{GRADE[q.grade]} Grade {q.subject}</span>
    <Big>{q.q}</Big>
    <Good>{q.a}</Good>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', maxWidth: 380 }}>
      {people.map((p) => { const a = answers[p.identity]; const ok = f.right(cur!, p.identity); return (
        <button key={p.identity} className="btn" title="Tap to flip right/wrong" onClick={() => set({ [`ok.${cur}.${p.identity}`]: !ok })}
          style={{ justifyContent: 'space-between', display: 'flex', gap: 10 }}>
          <span><strong>{p.identity === me ? 'You' : p.name}</strong>: {a ?? <span className="muted">no answer</span>}</span>
          <span style={{ color: ok ? 'var(--good)' : 'var(--rec)', fontWeight: 700 }}>{ok ? `✓ +${q.grade}` : '✗'}</span>
        </button>); })}
    </div>
    <span className="muted" style={{ fontSize: 12 }}>Tap a row to flip</span>
    {scores}
    <button className="btn btn-primary" onClick={() => set({ cur: null })}>Board</button>
  </>);
}

/* ---------------- Auction draft (G17) ---------------- */

const BUDGET = 20, SLOTS = 5;
type Won = { by: string; price: number };
const auctionMod = (m: M, who: string[]): string | null => resolveMod(m, who);
const auctionBidders = (m: M, who: string[]) => { const mod = auctionMod(m, who); return who.filter((id) => id !== mod); };

function auctionState(s: SharedStore, P: string, m: M, who: string[]) {
  const won = s.under<Won>(P + 'won.');
  const skipped = s.under<boolean>(P + 'skip.');
  const mine = (id: string) => Object.entries(won).filter(([, w]) => w.by === id);
  const spent = (id: string) => mine(id).reduce((a, [, w]) => a + w.price, 0);
  const count = (id: string) => mine(id).length;
  const left = (id: string) => BUDGET - spent(id);
  const maxBid = (id: string) => left(id) - Math.max(0, SLOTS - 1 - count(id));
  const items = (id: string) => mine(id).map(([i, w]) => ({ i, item: m.pool[Number(i)] as string, price: w.price }));
  const cur = s.get<number | null>(P + 'cur') ?? null;
  const bidders = who.filter((id) => count(id) < SLOTS);
  const live = cur != null ? s.under<number>(`${P}bid.${cur}.`) : {};
  const sealed = cur != null ? s.under<number>(`${P}sb.${cur}.`) : {};
  const top = Object.entries(live).sort((a, b) => b[1] - a[1])[0] as [string, number] | undefined;
  const last = s.get<{ item: string; by: string; price: number; bids?: Record<string, number> } | null>(P + 'last') ?? null;
  const remaining = (m.pool as string[]).map((_, i) => i).filter((i) => !won[String(i)] && !skipped[String(i)]);
  const done = who.length > 0 && (who.every((id) => count(id) >= SLOTS) || remaining.length === 0);
  return { won, skipped, remaining, spent, count, left, maxBid, items, cur, bidders, live, sealed, top, last, done };
}

function Auction({ store, P, m, me, people, name, amHost, setM }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; amHost: boolean; setM: (patch: M) => void;
}) {
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const [to, setTo] = useState<string | null>(null);
  const [price, setPrice] = useState('');
  const [custom, setCustom] = useState<{ cat: string; items: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = async () => {
    if (!custom || !custom.cat.trim() || custom.cat.trim() === 'Build a') { setErr('Type what they’re building first'); return; }
    setBusy(true); setErr('');
    try { const { items } = await generate<{ items: string[] }>('auction', custom.cat.trim()); setCustom((c) => c && { ...c, items: items.join(', ') }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const everyone = people.map((p) => p.identity);
  const mod = auctionMod(m, everyone); const amMod = mod === me;
  const who = auctionBidders(m, everyone); const bidPeople = people.filter((p) => who.includes(p.identity));
  const a = auctionState(store, P, m, who);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const cur = a.cur; const item: string | undefined = cur != null ? m.pool[cur] : undefined;
  const full = amMod || a.count(me) >= SLOTS; const max = a.maxBid(me);
  const untouched = !Object.keys(a.won).length && cur == null;
  const check = (raw: string, min = 1): number | null => {
    const n = Math.floor(Number(raw.replace(/[$,\s]/g, '')));
    if (!raw.trim() || !Number.isFinite(n)) { setErr('Enter a dollar amount'); return null; }
    if (n < min) { setErr(`At least $${min}`); return null; }
    if (n > max) { setErr(`You can go up to $${max} (need $1 for each empty slot)`); return null; }
    setErr(''); return n;
  };
  const sell = (by: string, p: number, bids?: Record<string, number>) => {
    set({ [`won.${cur}`]: { by, price: p }, cur: null, last: { item, by, price: p, ...(bids ? { bids } : {}) } });
    setAmt(''); setErr(''); setTo(null); setPrice('');
  };
  const putUp = (i: number) => { set({ cur: i, last: null, tie: null }); setAmt(''); setErr(''); setTo(null); setPrice(''); };
  const drawRandom = () => {
    if (!a.remaining.length) return;
    putUp(a.remaining[0]);
  };
  const seller = amMod || (!mod && amHost);
  const buyer = to && a.bidders.includes(to) ? to : (!m.blind && a.top ? a.top[0] : null);
  const sellTo = () => {
    if (!buyer) { setErr('Pick who won it'); return; }
    const raw = price || (!m.blind && a.top && a.top[0] === buyer ? String(a.top[1]) : '');
    const n = Math.floor(Number(raw.replace(/[$,\s]/g, '')));
    if (!raw.trim() || !Number.isFinite(n) || n < 1) { setErr('Enter what they paid'); return; }
    const cap = a.maxBid(buyer);
    if (n > cap) { setErr(`${name(buyer)} can pay up to $${cap}`); return; }
    sell(buyer, n, m.blind && Object.keys(a.sealed).length ? a.sealed : undefined);
  };
  const SellBox = seller && (
    <form onSubmit={(e) => { e.preventDefault(); sellTo(); }} className="gb-subcard">
      <span style={{ fontSize: 13, fontWeight: 600 }}>Call the sale</span>
      <Row>{a.bidders.map((id) => <button type="button" key={id} className="btn" aria-pressed={buyer === id} onClick={() => { setTo(id); setErr(''); }}
        style={{ minHeight: 34, background: buyer === id ? 'var(--accent)' : undefined, color: buyer === id ? 'var(--bg)' : undefined }}>{id === me ? 'Me' : name(id)} <span style={{ opacity: 0.75, fontSize: 12 }}>(max ${a.maxBid(id)})</span></button>)}</Row>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: 13 }}>For</span>
        <input className="input" inputMode="numeric" placeholder={!m.blind && a.top && buyer === a.top[0] ? `$${a.top[1]}` : '$'} value={price} onChange={(e) => { setPrice(e.target.value); setErr(''); }} style={{ width: 96, textAlign: 'center', minHeight: 40 }} />
        <button className="btn btn-primary" style={{ minHeight: 40 }} disabled={!buyer}>{buyer ? `Sold to ${buyer === me ? 'me' : name(buyer)}` : 'Sold'}</button>
      </div>
    </form>);

  const sealedIn = Object.keys(a.sealed).length;
  const allSealed = a.bidders.length > 0 && a.bidders.every((id) => a.sealed[id] !== undefined);
  const revealBlind = () => {
    const ranked = Object.entries(a.sealed).sort((x, y) => y[1] - x[1]);
    if (!ranked.length) return;
    const tied = ranked.filter(([, v]) => v === ranked[0][1]);
    if (tied.length > 1) { set({ ...Object.fromEntries(Object.keys(a.sealed).map((id) => [`sb.${cur}.${id}`, null])), tie: { item, ids: tied.map(([id]) => id), price: ranked[0][1] } }); return; }
    set({ tie: null }); sell(ranked[0][0], ranked[0][1], a.sealed);
  };
  const tie = store.get<{ item: string; ids: string[]; price: number } | null>(P + 'tie') ?? null;

  return (<>
    <Big>{m.cat}</Big>
    {everyone.length >= 2 && untouched && <ModPicker people={people} modId={mod} me={me} allowNone onPick={(id) => setM({ mod: id })} />}
    {!amMod && !full && <span className="muted" style={{ fontSize: 13 }}>${a.left(me)} left ({a.count(me)}/{SLOTS})</span>}
    {(amMod || (!mod && amHost)) && !a.done && cur == null && who.length > 1 && (
      <label className="gb-check">
        <input type="checkbox" checked={!!m.blind} onChange={(e) => setM({ blind: e.target.checked })} />
        <span>Blind bids</span>
      </label>)}

    {(amMod || (!mod && amHost)) && untouched && (
      <div className="gb-subcard" style={{ width: '100%' }}>
        <Row>{C.DRAFT_POOLS.map((p) => <button key={p.cat} className="gb-chip-btn" aria-pressed={m.cat === p.cat}
          onClick={() => { setCustom(null); setM({ cat: p.cat, pool: C.shuffle(p.items).slice(0, Math.max(13, SLOTS * who.length + 3)) }); }}>{p.cat}</button>)}
          <button className="gb-chip-btn" onClick={() => setCustom(custom ? null : { cat: 'Build a ', items: '' })}>Custom</button></Row>
        {custom && (
          <form onSubmit={(e) => { e.preventDefault(); const items = custom.items.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
            if (!custom.cat.trim() || items.length < SLOTS) { setErr(`Need a name and ${SLOTS}+ items`); return; }
            setErr(''); setM({ cat: custom.cat.trim(), pool: C.shuffle(items) }); setCustom(null); }}
            style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', width: '100%', maxWidth: 500 }}>
            <input className="input" placeholder="Theme" value={custom.cat} onChange={(e) => setCustom({ ...custom, cat: e.target.value })} style={{ width: '100%' }} />
            <button type="button" className="btn" disabled={busy} onClick={gen}>{busy ? 'Generating…' : 'Generate'}</button>
            <textarea className="input" placeholder="Items, comma separated" value={custom.items} onChange={(e) => setCustom({ ...custom, items: e.target.value })} rows={3} style={{ width: '100%', padding: '8px 12px' }} />
            <button className="btn btn-primary">Use</button>
          </form>)}
        {err && cur == null && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      </div>)}

    {a.last && cur == null && <div className="gb-stamp">🔨 SOLD: {name(a.last.by)}, {a.last.item} (${a.last.price})</div>}

    {/* Moderator picks from pool; All-play draws randomly so neither peeks */}
    {!a.done && cur == null && (mod
      ? (amMod
        ? <Row>{(m.pool as string[]).map((it, i) => !a.won[String(i)] && !a.skipped[String(i)] && <button key={i} className="btn" style={{ minHeight: 34, fontSize: 13 }} onClick={() => putUp(i)}>{it}</button>)}</Row>
        : <span className="muted" style={{ fontSize: 13 }}>{name(mod)} is picking…</span>)
      : <button className="btn btn-primary" onClick={drawRandom}>Draw item ({a.remaining.length} left)</button>)}

    {!a.done && cur != null && (<>
      <Secret label="Item">{item}</Secret>
      {!m.blind ? (<>
        {a.top && <div className="gb-turn-pill">{name(a.top[0])} ${a.top[1]}</div>}
        {!full && (
          <form onSubmit={(e) => { e.preventDefault(); const n = check(amt, (a.top?.[1] ?? 0) + 1); if (n !== null) { set({ [`bid.${cur}.${me}`]: n }); setAmt(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <input className="input" inputMode="numeric" placeholder={`Max $${max}`} value={amt} onChange={(e) => { setAmt(e.target.value); setErr(''); }} style={{ width: 120, textAlign: 'center' }} />
            <button className="btn btn-primary">Bid</button>
          </form>)}
        {SellBox}
      </>) : (<>
        {tie && tie.item === item && <div className="gb-alert">Tie at ${tie.price}. Bid again.</div>}
        {!full && (a.sealed[me] !== undefined
          ? <span className="chip" style={{ color: 'var(--good)' }}>Locked ${a.sealed[me]}</span>
          : <form onSubmit={(e) => { e.preventDefault(); const n = check(amt); if (n !== null) { set({ [`sb.${cur}.${me}`]: n }); setAmt(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <input className="input" inputMode="numeric" placeholder={`Max $${max}`} value={amt} onChange={(e) => { setAmt(e.target.value); setErr(''); }} style={{ width: 120, textAlign: 'center' }} />
              <button className="btn btn-primary">Lock</button>
            </form>)}
        <ReadyBar people={people.filter((p) => a.bidders.includes(p.identity))} me={me} isReady={(id) => a.sealed[id] !== undefined} />
        {(amHost || amMod || allSealed) && <button className={allSealed ? 'btn btn-primary' : 'btn'} disabled={sealedIn === 0} onClick={revealBlind}>Reveal</button>}
        {amMod && SellBox}
      </>)}
      {err && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      {seller && (
        <Row>
          {mod ? <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ cur: null, tie: null })}>Put back</button>
            : <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ [`skip.${cur}`]: true, cur: null, tie: null })}>Skip</button>}
        </Row>
      )}
    </>)}

    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, bidPeople.length)}, minmax(0, 1fr))`, gap: 10, width: '100%' }}>
      {bidPeople.map((p) => { const mine = a.items(p.identity); return (
        <div key={p.identity} className="gb-player-card">
          <div className="gb-player-head" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
              <strong>{p.identity === me ? 'You' : p.name}</strong>
            </span>
            <span className="muted" style={{ fontSize: 12 }}>${a.left(p.identity)} left</span>
          </div>
          <div className="budget-track" style={{ height: 4, marginBottom: 4 }}>
            <div className="budget-fill" style={{ width: `${Math.max(0, (a.left(p.identity) / BUDGET) * 100)}%`, background: hostColor(p.name, p.identity) }} />
          </div>
          {Array.from({ length: SLOTS }, (_, k) => { const w = mine[k]; return (
            <div key={k} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 6, opacity: w ? 1 : 0.35 }}>
              <span style={{ textAlign: 'left' }}>{k + 1}. {w ? w.item : '—'}</span>
              {w && <span style={{ flex: 'none' }}>${w.price}{seller && <button className="btn btn-ghost" title="Undo sale" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={() => set({ [`won.${w.i}`]: null, last: null })}>×</button>}</span>}
            </div>); })}
        </div>); })}
    </div>
  </>);
}

/* ---------------- $15 (G28) ---------------- */

const f15Mod = (m: M, who: string[]): string | null => resolveMod(m, who);
function f15State(s: SharedStore, P: string, m: M, who: string[]) {
  const mod = f15Mod(m, who); const players = who.filter((id) => id !== mod);
  const g = m.g15 as Goal15;
  const picks = s.under<string>(P + 'pick.');
  const takenBy = (ci: number, ii: number) => picks[`${ci}.${ii}`] ?? null;
  const build = (id: string) => g.cats.map((_, ci) => { const ii = g.cats[ci].items.findIndex((_, k) => takenBy(ci, k) === id); return ii < 0 ? null : ii; });
  const spent = (id: string) => build(id).reduce<number>((a, ii) => a + (ii === null ? 0 : ii + 1), 0);
  const full = (id: string) => build(id).every((ii) => ii !== null);
  const cheapestIdx = (ci: number) => { const c = g.cats[ci]; const idx = c.items.findIndex((_, k) => !takenBy(ci, k)); return idx < 0 ? Infinity : idx + 1; };
  const canPick = (id: string, ci: number, ii: number) => {
    if (takenBy(ci, ii) || build(id)[ci] !== null) return false;
    const rest = g.cats.reduce((a, _, k) => a + (k === ci || build(id)[k] !== null ? 0 : cheapestIdx(k)), 0);
    return spent(id) + ii + 1 + rest <= BUDGET15;
  };
  const anyPick = (id: string) => g.cats.some((c, ci) => c.items.some((_, ii) => canPick(id, ci, ii)));
  const open = players.filter((id) => !full(id));
  const done = players.length > 0 && !open.length;
  const cat = done ? g.cats.length : g.cats.findIndex((_, ci) => players.some((id) => build(id)[ci] === null));
  const t = s.get<number>(P + `skip.${cat}`) ?? 0;
  const rot = players.length ? [...players.slice(cat % players.length), ...players.slice(0, cat % players.length)] : [];
  const waiting = rot.filter((id) => build(id)[cat] === null);
  const turn = !done && waiting.length ? waiting[t % waiting.length] : null;
  const anyInCat = (id: string) => g.cats[cat]?.items.some((_, ii) => canPick(id, cat, ii)) ?? false;
  return { mod, players, g, takenBy, build, spent, full, canPick, anyPick, anyInCat, cat, t, turn, done, cheapestIdx };
}

function Fifteen({ store, P, m, me, people, name, setM, again, nextHost }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; setM: (patch: M) => void; again: (host?: string) => void; nextHost: () => string;
}) {
  const who = people.map((p) => p.identity);
  const f = f15State(store, P, m, who);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const amMod = f.mod === me; const isHost = m.host === me || !who.includes(m.host);
  const runs = amMod || (!f.mod && isHost);
  const you = (id: string) => (id === me ? 'You' : name(id));
  const nothingPicked = f.players.every((id) => f.build(id).every((ii) => ii === null));
  const myTurn = f.turn === me;
  const stuck = f.turn ? !f.anyInCat(f.turn) : false;
  const seeAll = amMod || f.done;
  const pick = (ci: number, ii: number) => {
    if (!f.turn || ci !== f.cat || f.takenBy(ci, ii) || f.build(f.turn)[ci] !== null) return;
    if (stuck ? f.cheapestIdx(ci) !== ii + 1 : !f.canPick(f.turn, ci, ii)) return;
    set({ [`pick.${ci}.${ii}`]: f.turn });
  };
  const votes = store.under<string>(P + 'vote.');
  const tally: Record<string, number> = {}; for (const v of Object.values(votes)) tally[v] = (tally[v] ?? 0) + 1;
  const blank = (): Goal15 => ({ goal: '', cats: Array.from({ length: 5 }, () => ({ name: '', items: ['', '', '', '', ''] })) });
  const [own, setOwn] = useState<Goal15 | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const gen = async () => {
    if (!own?.goal.trim()) { setErr('Type the goal first'); return; }
    setBusy(true); setErr('');
    try { const { cats } = await generate<{ cats: Category15[] }>('fifteen', own.goal.trim()); setOwn((o) => o && { ...o, cats }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const useOwn = () => {
    if (!own) return;
    const cats = own.cats.map((c) => ({ name: c.name.trim(), items: c.items.map((x) => x.trim()) })).filter((c) => c.name && c.items.every(Boolean));
    if (!own.goal.trim() || cats.length < 3) { setErr('Give it a goal and at least 3 full categories'); return; }
    setM({ g15: { goal: own.goal.trim().replace(/^\$?15\s*(to\s+)?/i, '').replace(/^./, (ch) => ch.toUpperCase()), cats } }); setOwn(null); setErr('');
  };
  const editCat = (ci: number, patch: Partial<Category15>) => setOwn((o) => o && { ...o, cats: o.cats.map((c, k) => (k === ci ? { ...c, ...patch } : c)) });

  return (<>
    <Big>${BUDGET15} to {f.g.goal.charAt(0).toLowerCase() + f.g.goal.slice(1)}</Big>
    {who.length >= 2 && nothingPicked && <ModPicker people={people} modId={f.mod} me={me} allowNone onPick={(id) => setM({ mod: id })} />}
    {runs && nothingPicked && (
      <div className="gb-subcard" style={{ width: '100%' }}>
        <Row>{GOALS15.map((g) => <button key={g.goal} className="gb-chip-btn" aria-pressed={f.g.goal === g.goal} onClick={() => { setOwn(null); setM({ g15: g }); }}>{g.goal}</button>)}
          <button className="gb-chip-btn" onClick={() => { setErr(''); setOwn(own ? null : blank()); }}>Custom</button></Row>
        {own && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', width: '100%' }}>
            <div style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 620, flexWrap: 'wrap' }}>
              <span style={{ alignSelf: 'center', fontWeight: 700 }}>$15 to</span>
              <input className="input" placeholder="e.g. survive a family reunion" value={own.goal} onChange={(e) => setOwn({ ...own, goal: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
              <button type="button" className="btn" disabled={busy} onClick={gen}>{busy ? 'Generating…' : own.cats.some((c) => c.name) ? '✨ Regenerate' : '✨ Generate'}</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, width: '100%' }}>
              {own.cats.map((c, ci) => (
                <div key={ci} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <input className="input" placeholder={`Category ${ci + 1}`} value={c.name} onChange={(e) => editCat(ci, { name: e.target.value })} style={{ fontWeight: 700, minHeight: 32, fontSize: 13 }} />
                  {c.items.map((it, ii) => (
                    <div key={ii} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <span style={{ color: 'var(--good)', fontWeight: 700, fontSize: 12, width: 18 }}>${ii + 1}</span>
                      <input className="input" value={it} onChange={(e) => editCat(ci, { items: c.items.map((x, k) => (k === ii ? e.target.value : x)) })} style={{ minHeight: 28, fontSize: 12, padding: '2px 6px', flex: 1, minWidth: 0 }} />
                    </div>))}
                </div>))}
            </div>
            <button className="btn btn-primary" onClick={useOwn}>Use this goal</button>
          </div>)}
        {err && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      </div>)}

    {!f.done && f.players.includes(me) && (
      <div className="budget-meter">
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
          <span className="muted">{f.g.cats[f.cat].name} ({f.cat + 1}/{f.g.cats.length})</span>
          <strong style={{ color: BUDGET15 - f.spent(me) < 0 ? 'var(--rec)' : 'var(--good)' }}>${BUDGET15 - f.spent(me)} left</strong>
        </div>
        <div className="budget-track"><div className="budget-fill" style={{ width: `${Math.max(0, Math.min(100, ((BUDGET15 - f.spent(me)) / BUDGET15) * 100))}%` }} /></div>
      </div>
    )}
    {!f.done && f.turn && (
      <div className="gb-turn-pill">
        <span className="host-dot" style={{ background: hostColor(name(f.turn), f.turn) }} />
        {myTurn ? 'Your pick' : `${name(f.turn)}’s pick`}
        {amMod ? ` ($${BUDGET15 - f.spent(f.turn)} left)` : ''}
      </div>
    )}

    {/* Responsive auto-fit columns + wrapping buttons prevent text overlap at all viewport widths */}
    <div style={{ display: 'grid', gridTemplateColumns: seeAll ? 'repeat(auto-fit, minmax(150px, 1fr))' : 'minmax(0, 400px)', justifyContent: 'center', gap: 10, width: '100%' }}>
      {f.g.cats.map((c, ci) => (seeAll || ci === f.cat) && (
        <div key={ci} className={`f15-col${!f.done && ci === f.cat ? ' active' : ''}`} style={{ opacity: amMod && !f.done && ci !== f.cat ? 0.55 : 1 }}>
          <div className="f15-col-head">
            <span>{c.name}</span>
            {amMod && !f.done && ci === f.cat && <span className="pill" style={{ background: 'var(--accent)', color: 'var(--bg)' }}>NOW</span>}
          </div>
          {c.items.map((it, ii) => {
            const by = f.takenBy(ci, ii);
            const can = !f.done && !!f.turn && ci === f.cat && (myTurn || amMod) && !by && f.build(f.turn)[ci] === null && (stuck ? f.cheapestIdx(ci) === ii + 1 : f.canPick(f.turn, ci, ii));
            const tooExpensive = !by && !f.done && ci === f.cat && !!f.turn && f.build(f.turn)[ci] === null && !can;
            return (
              <button key={ii} className="btn btn-wrap f15-item" disabled={!can} onClick={() => pick(ci, ii)}
                title={by ? `Picked by ${name(by)}` : tooExpensive ? 'Leaves too little for remaining categories' : undefined}
                style={{ opacity: by ? 0.42 : can || f.done ? 1 : 0.55 }}>
                <span style={{ textDecoration: by && f.players.length > 1 ? 'line-through' : undefined, flex: 1, minWidth: 0 }}>
                  {it}
                  {by && <span style={{ display: 'block', fontSize: 11, color: hostColor(name(by), by), textDecoration: 'none', fontWeight: 600 }}>{you(by)}</span>}
                </span>
                <strong className="f15-price" style={{ background: PRICE_BG[ii] ?? PRICE_BG[0], color: PRICE_FG[ii] ?? PRICE_FG[0] }}>${ii + 1}</strong>
              </button>); })}
        </div>))}
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, f.players.length)}, minmax(0, 1fr))`, gap: 10, width: '100%' }}>
      {f.players.map((id) => { const b = f.build(id); return (
        <div key={id} className="gb-player-card">
          <div className="gb-player-head" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="host-dot" style={{ background: hostColor(name(id), id) }} />
              <strong>{you(id)}</strong>
            </span>
            <span className="muted" style={{ fontSize: 12, color: f.spent(id) > BUDGET15 ? 'var(--rec)' : undefined }}>${f.spent(id)} / ${BUDGET15}</span>
          </div>
          {f.g.cats.map((c, ci) => { const ii = b[ci]; if (!seeAll && ci > f.cat) return null; return (
            <div key={ci} style={{ fontSize: 13, display: 'flex', justifyContent: 'space-between', gap: 6, opacity: ii === null ? 0.4 : 1 }}>
              <span style={{ textAlign: 'left' }}><span className="muted">{c.name}:</span> {ii === null ? '—' : c.items[ii]}</span>
              {ii !== null && <span style={{ flex: 'none' }}>${ii + 1}{runs && <button className="btn btn-ghost" title="Undo pick" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={() => set({ [`pick.${ci}.${ii}`]: null })}>×</button>}</span>}
            </div>); })}
        </div>); })}
    </div>

    {runs && !f.done && f.turn && f.players.length > 1 && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ [`skip.${f.cat}`]: f.t + 1 })}>Skip turn</button>}
    {f.done && (<>
      {f.players.length > 1 ? (<>
        <Vote people={people.filter((p) => f.players.includes(p.identity))} mine={votes[me]} onVote={(id) => set({ [`vote.${me}`]: id })} />
        {Object.keys(tally).length > 0 && <span className="muted" style={{ fontSize: 13 }}>{f.players.map((id) => `${you(id)} ${tally[id] ?? 0}`).join(', ')}</span>}
      </>) : <Good>Spent ${f.spent(f.players[0])}</Good>}
      {runs && <Row><button className="btn btn-primary" onClick={() => again()}>New goal</button>{f.mod && <button className="btn" onClick={() => again(nextHost())}>Swap host</button>}</Row>}
    </>)}
  </>);
}
function f15Winners(s: SharedStore, P: string, m: M, who: string[]): string[] | null {
  const f = f15State(s, P, m, who); if (!f.done || f.players.length < 2) return null;
  const t: Record<string, number> = {}; for (const v of Object.values(s.under<string>(P + 'vote.'))) t[v] = (t[v] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(t)); const lead = Object.keys(t).filter((id) => t[id] === top);
  return top > 0 && lead.length === 1 && Object.keys(s.under(P + 'vote.')).length >= who.length ? lead : null;
}

/* ---------------- Fast Money, moderated (G27) & Rare Air (G29) ---------------- */

const fmmPlayers = (m: M): string[] => ((m.order ?? []) as string[]).filter((id) => id !== m.host);
const FMM_SECS = [15, 20, 20];
const fmmAnswer = (s: SharedStore, P: string, id: string, qi: number) => s.get<string | null>(`${P}a.${id}.${qi}`) ?? null;
export function rarePoints(guess: string | null | undefined, sv: Survey): number {
  const i = matchAnswer(guess, sv); if (i < 0) return 0;
  const ns = sv.answers.map((x) => x.n); const hi = Math.max(...ns), lo = Math.min(...ns);
  return hi === lo ? 100 : Math.round(10 + (90 * (hi - sv.answers[i].n)) / (hi - lo));
}
const pointsFor = (rare: boolean, guess: string | null | undefined, sv: Survey) => (rare ? rarePoints(guess, sv) : autoPoints(guess, sv));
const fmmPoints = (s: SharedStore, P: string, sv: Survey, qi: number, id: string, rare = false) =>
  s.get<number>(`${P}pts.${qi}.${id}`) ?? pointsFor(rare, fmmAnswer(s, P, id, qi), sv);
const SOLO_TARGET = 140;
const RARE_TARGET = 350;

export function fmmTable(s: SharedStore, P: string, m: M, name: (id: string) => string): FmTable {
  const pl = fmmPlayers(m); const qs: Survey[] = m.qs ?? []; const shown = s.get<number>(P + 'shown') ?? 0;
  const totals = pl.map(() => 0);
  const rows = qs.map((sv, i) => ({
    q: i < shown ? sv.q : null,
    cells: pl.map((id, j) => {
      if (i >= shown) return { a: null, p: null };
      const p = fmmPoints(s, P, sv, i, id, !!m.rare); totals[j] += p;
      return { a: fmmAnswer(s, P, id, i) || '—', p };
    }),
  }));
  return { cols: pl.map(name), rows, totals, done: pl.length > 0 && shown >= qs.length, rare: !!m.rare };
}
export function fmmWinners(t: FmTable, pl: string[], rare = false): string[] | null {
  if (!t.done || !pl.length) return null;
  if (pl.length === 1) return t.totals[0] >= (rare ? RARE_TARGET : SOLO_TARGET) ? [pl[0]] : [];
  const top = Math.max(...t.totals); return top > 0 ? pl.filter((_, j) => t.totals[j] === top) : [];
}

function ModFastMoney({ store, P, m, me, people, name, setM, again, nextHost }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; again: (host?: string) => void; nextHost: () => string;
}) {
  const [said, setSaid] = useState('');
  const [warn, setWarn] = useState('');
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const who = people.map((p) => p.identity);
  const qs: Survey[] = m.qs; const pl = fmmPlayers(m);
  const amMod = m.host === me || !who.includes(m.host);
  const you = (id: string) => (id === me ? 'You' : name(id));
  const rare = !!m.rare;

  if (m.phase === 'results') {
    const t = fmmTable(store, P, m, name); const shown = store.get<number>(P + 'shown') ?? 0;
    const w = fmmWinners(t, pl, rare); const sum = t.totals.reduce((a, b) => a + b, 0); const goal = rare ? RARE_TARGET : SOLO_TARGET;
    return (<>
      <Big>{t.done ? 'Results' : 'Reveal'}</Big>
      <FmBoardView t={t} canEdit={amMod} onEdit={(i, j, v) => set({ [`pts.${i}.${pl[j]}`]: v })} rare={rare} />
      {amMod && !t.done && <Row>
        <button className="btn btn-primary" onClick={() => set({ shown: shown + 1 })}>Reveal {shown + 1}</button>
        <button className="btn" onClick={() => set({ shown: qs.length })}>Reveal all</button>
      </Row>}
      {t.done && (<>
        <Good>{pl.length === 1
          ? (t.totals[0] >= goal ? `${you(pl[0])} wins with ${t.totals[0]}` : `${you(pl[0])} scored ${t.totals[0]} (${goal} needed)`)
          : w?.length ? `${w.map(you).join(' & ')} win${w.length > 1 || w[0] === me ? '' : 's'} with ${Math.max(...t.totals)}` : 'Nobody scored'}</Good>
        {pl.length > 1 && !rare && <span className="muted" style={{ fontSize: 13 }}>Combined {sum} ({sum >= 200 ? 'cleared 200' : `${200 - sum} short of 200`})</span>}
        <details style={{ fontSize: 13, textAlign: 'left', width: '100%', maxWidth: 680 }}>
          <summary className="muted" style={{ cursor: 'pointer' }}>{rare ? 'Rarest answers' : 'Top answers'}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
            {qs.map((sv, i) => <span key={i}><span className="muted">{i + 1}. {sv.q}:</span> {(rare ? [...sv.answers].reverse() : sv.answers).slice(0, 3).map((x) => `${x.a} (${x.n})`).join(', ')}</span>)}
          </div>
        </details>
        {amMod && <Row><button className="btn btn-primary" onClick={() => again()}>Play again</button><button className="btn" onClick={() => again(nextHost())}>Rotate host</button></Row>}
      </>)}
    </>);
  }

  const turn: number = m.turn ?? 0; const cur = pl[turn];
  if (!cur) return <span className="muted">Fast Money needs a moderator and at least one player.</span>;
  const qi = store.get<number>(P + `q.${cur}`) ?? 0; const sv = qs[qi];
  const answered = (id: string, i: number) => fmmAnswer(store, P, id, i) !== null;
  const done = qs.every((_, i) => answered(cur, i));
  const endsAt = store.get<number>(P + `end.${cur}`) ?? undefined;
  const timeUp = !!endsAt && Date.now() >= endsAt;
  const secs = FMM_SECS[Math.min(turn, FMM_SECS.length - 1)];
  const isLast = turn >= pl.length - 1;
  const untouched = turn === 0 && !endsAt && qs.every((_, i) => !answered(cur, i));
  const waitingPlayers = pl.slice(turn + 1);
  const nextOpen = (from: number, also?: number) => {
    for (let k = 1; k <= qs.length; k++) { const i = (from + k) % qs.length; if (i !== also && !answered(cur, i)) return i; }
    return -1;
  };
  const accept = (text: string) => {
    const v = text.trim(); setWarn('');
    if (v && !rare) {
      const hit = matchAnswer(v, sv);
      const dup = pl.slice(0, turn).find((id) => { const a = fmmAnswer(store, P, id, qi); return !!a && (norm(a) === norm(v) || (hit >= 0 && matchAnswer(a, sv) === hit)); });
      if (dup) { setWarn(`Already said by ${name(dup)}. Ask for another.`); return; }
    }
    const nx = nextOpen(qi, qi);
    set({ [`a.${cur}.${qi}`]: v, [`q.${cur}`]: nx < 0 ? qi : nx }); setSaid('');
  };
  const pass = () => { const nx = nextOpen(qi); if (nx >= 0) set({ [`q.${cur}`]: nx }); setSaid(''); setWarn(''); };
  const finishTurn = () => { setSaid(''); setWarn(''); if (isLast) { setM({ phase: 'results' }); set({ shown: 0 }); } else setM({ turn: turn + 1 }); };
  const dots = <span style={{ letterSpacing: 4 }}>{qs.map((_, i) => (answered(cur, i) ? '●' : '○')).join('')}</span>;

  // CRITICAL PRIVACY FIX: waiting players see the Soundproof Booth ONLY (no questions, no timer!)
  if (!amMod) {
    const mine = cur === me; const waiting = pl.indexOf(me) > turn;
    if (waiting) {
      return (<>
        {untouched && <ModPicker people={people} modId={m.host} me={me} onPick={(id) => id && setM({ host: id })} />}
        <BoothCard activeName={name(cur)} nextLabel={`Player ${pl.indexOf(me) + 1} of ${pl.length}`} />
      </>);
    }
    return (<>
      {untouched && <ModPicker people={people} modId={m.host} me={me} onPick={(id) => id && setM({ host: id })} />}
      {waitingPlayers.length > 0 && <span className="muted" style={{ fontSize: 12 }}>🔇 {waitingPlayers.map(name).join(', ')} soundproofed</span>}
      <Big>{mine ? 'Your turn' : `${name(cur)} is answering`}</Big>
      {endsAt && !done ? <Timer endsAt={endsAt} totalMs={secs * 1000} /> : !done && <span className="muted" style={{ fontSize: 13 }}>{secs} seconds</span>}
      {!done && <Secret label={`Question ${qi + 1} of ${qs.length}`}>{sv.q}</Secret>}
      {dots}
    </>);
  }

  const prev = pl.slice(0, turn).map((id) => ({ id, a: fmmAnswer(store, P, id, qi) })).filter((x) => x.a);
  return (<>
    {untouched && <ModPicker people={people} modId={m.host} me={me} onPick={(id) => id && setM({ host: id })} />}
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', fontSize: 13 }} className="muted">
      <span><strong style={{ color: 'var(--text)' }}>{you(cur)}</strong> {pl.length > 1 ? `(${turn + 1}/${pl.length})` : ''}</span>
      {dots}
      {waitingPlayers.length > 0 && <span>🔇 {waitingPlayers.map(name).join(', ')} muted</span>}
    </div>
    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      {endsAt ? <Timer endsAt={endsAt} totalMs={secs * 1000} /> : <button className="btn btn-primary" onClick={() => set({ [`end.${cur}`]: Date.now() + secs * 1000 })}>Start {secs}s</button>}
      {endsAt && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ [`end.${cur}`]: Date.now() + 10000 })}>+10s</button>}
    </div>
    {!done ? (<>
      <Secret label={`Question ${qi + 1}`}>{sv.q}</Secret>
      {prev.length > 0 && <div className="gb-alert">Already said: {prev.map((x) => `${name(x.id)} “${x.a}”`).join(', ')}</div>}
      <form onSubmit={(e) => { e.preventDefault(); if (said.trim()) accept(said); }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
        <input className="input" autoFocus placeholder="Type answer" value={said} onChange={(e) => { setSaid(e.target.value); setWarn(''); }} style={{ width: 240 }} />
        <button className="btn btn-primary">Accept</button>
      </form>
      {warn && <span style={{ color: 'var(--rec)', fontSize: 13, fontWeight: 500 }}>{warn}</span>}
      <Row>
        <button className="btn" onClick={pass} disabled={nextOpen(qi) < 0}>Pass</button>
        <button className="btn" onClick={() => accept('')}>No answer</button>
      </Row>
      <Row>{(rare ? [...sv.answers].reverse() : sv.answers).map((x, i) => <button key={i} className="btn btn-wrap" style={{ minHeight: 32, fontSize: 13 }} onClick={() => accept(x.a)}>{x.a} <span className="muted">{rare ? rarePoints(x.a, sv) : x.n}</span></button>)}</Row>
    </>) : <Good>All 5 answered</Good>}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, minWidth: 280, textAlign: 'left' }}>
      {qs.map((q, i) => { const a = fmmAnswer(store, P, cur, i); return (
        <div key={i} onClick={() => !done && set({ [`q.${cur}`]: i })} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, cursor: done ? 'default' : 'pointer', fontWeight: i === qi && !done ? 600 : 400 }}>
          <span className="muted">{i + 1}. {q.q.length > 38 ? q.q.slice(0, 37) + '…' : q.q}</span>
          <span>{a === null ? '' : a ? `${a} (${pointsFor(rare, a, q)})` : '—'}{a !== null && <button className="btn btn-ghost" title="Clear" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={(e) => { e.stopPropagation(); set({ [`a.${cur}.${i}`]: null, [`q.${cur}`]: i }); }}>×</button>}</span>
        </div>); })}
    </div>
    {(done || timeUp || endsAt) && <button className={done || timeUp ? 'btn btn-primary' : 'btn'} onClick={finishTurn}>{isLast ? 'Show results' : `Next: ${name(pl[turn + 1])}`}</button>}
  </>);
}

/* ---------------- Fast Money, no sound (G3) ---------------- */

export type FmTable = {
  cols: string[];
  rows: { q: string | null; cells: { a: string | null; p: number | null }[] }[];
  totals: number[];
  done: boolean;
  rare?: boolean;
};

export function fmTable(s: SharedStore, P: string, m: M, name: (id: string) => string): FmTable {
  const G: string[] = m.guessers ?? []; const qs: Survey[] = m.qs ?? [];
  const fa = s.get<number>(P + 'fa') ?? 0; const fp = s.get<number>(P + 'fp') ?? 0;
  const totals = G.map(() => 0);
  const rows = qs.map((sv, i) => ({
    q: fa > i * G.length ? sv.q : null,
    cells: G.map((id, j) => {
      const k = i * G.length + j; const p = k < fp ? fmPoints(s, P, sv, i, id) : null;
      if (p !== null) totals[j] += p;
      return { a: k < fa ? (s.get<string>(`${P}guess.${i}.${id}`) || '—') : null, p };
    }),
  }));
  return { cols: G.map(name), rows, totals, done: G.length > 0 && fp >= qs.length * G.length };
}
const fmPoints = (s: SharedStore, P: string, sv: Survey, i: number, id: string) =>
  s.get<number>(`${P}pts.${i}.${id}`) ?? autoPoints(s.get<string>(`${P}guess.${i}.${id}`), sv);

export function fmWinners(t: FmTable, guessers: string[]): string[] | null {
  if (!t.done || !guessers.length) return null;
  if (guessers.length === 1) return t.totals[0] >= SOLO_TARGET ? [guessers[0]] : [];
  const top = Math.max(...t.totals); return top > 0 ? guessers.filter((_, j) => t.totals[j] === top) : [];
}

function FmBoardView({ t, canEdit, onEdit, rare }: { t: FmTable; canEdit: boolean; onEdit: (row: number, col: number, v: number) => void; rare?: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const cell: React.CSSProperties = { background: 'rgba(8, 10, 16, 0.85)', color: '#fff', fontWeight: 800, minHeight: 46, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px', fontSize: 17, lineHeight: 1.15, textAlign: 'left', borderRadius: 6 };
  const cols = t.cols.map(() => 'minmax(0,1fr) 64px').join(' ');
  const isRare = rare || t.rare;
  const maxTot = Math.max(0, ...t.totals);
  const goal = isRare ? RARE_TARGET : t.cols.length > 1 ? 200 : SOLO_TARGET;
  const sumTot = t.totals.reduce((a, b) => a + b, 0);
  const barVal = isRare ? maxTot : t.cols.length > 1 ? sumTot : maxTot;
  return (
    <>
      <div style={{ width: '100%', maxWidth: 820, padding: 16, borderRadius: 16, border: `2px solid ${isRare ? 'rgba(45,212,191,.55)' : 'rgba(96,165,250,.5)'}`, background: isRare ? 'radial-gradient(ellipse at top, #115E59 0%, #0F2942 55%, #0B1120 100%)' : 'radial-gradient(ellipse at top, #1D4ED8 0%, #152D70 55%, #0B1638 100%)', display: 'flex', flexDirection: 'column', gap: 9, boxShadow: '0 20px 50px -16px rgba(0,0,0,.7)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 8 }}>
          {t.cols.map((c, j) => <span key={j} style={{ gridColumn: 'span 2', color: '#fff', fontWeight: 800, fontSize: 13, textAlign: 'left', letterSpacing: 0.8 }}>{c.toUpperCase()}</span>)}
        </div>
        {t.rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ color: isRare ? '#99F6E4' : '#BFDBFE', fontSize: 12, minHeight: 15, textAlign: 'left', fontWeight: 500 }}>{r.q ? `${i + 1}. ${r.q}` : ''}</span>
            <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 8 }}>
              {r.cells.map((c, j) => {
                const key = `${i}.${j}`;
                const badge = isRare ? rarityBadge(c.p) : null;
                return [
                  <div key={key + 'a'} style={{ ...cell, fontSize: (c.a?.length ?? 0) > 16 ? 14 : 17, animation: c.a ? 'gbFlip .28s ease-out' : undefined }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.a ?? ''}</span>
                    {badge && <span className={`rarity-tag ${badge.cls}`}>{badge.label}</span>}
                  </div>,
                  <div key={key + 'p'} style={{ ...cell, justifyContent: 'center', padding: 0, cursor: canEdit && c.p !== null ? 'pointer' : 'default', color: isRare && (c.p ?? 0) >= 85 ? '#5EEAD4' : '#fff', animation: c.p !== null ? 'gbPop .22s ease-out' : undefined }}
                    title={canEdit && c.p !== null ? 'Edit points' : undefined}
                    onClick={() => canEdit && c.p !== null && setEditing(key)}>
                    {editing === key
                      ? <input autoFocus type="number" min={0} max={200} defaultValue={c.p ?? 0} style={{ width: 54, background: '#000', color: '#fff', border: '1px solid var(--accent)', fontWeight: 800, fontSize: 16, textAlign: 'center' }}
                          onBlur={(e) => { onEdit(i, j, Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0)))); setEditing(null); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(null); }} />
                      : c.p ?? ''}
                  </div>,
                ];
              })}
            </div>
          </div>
        ))}
        <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 8, marginTop: 4 }}>
          {t.totals.map((n, j) => [
            <span key={j + 'l'} style={{ color: '#fff', fontWeight: 800, fontSize: 13, textAlign: 'right', alignSelf: 'center', paddingRight: 6, letterSpacing: 0.8 }}>TOTAL</span>,
            <div key={j + 'n'} style={{ ...cell, justifyContent: 'center', padding: 0, background: isRare ? '#134E4A' : '#0B1D4D', border: '2px solid rgba(255,255,255,.8)' }}>{n}</div>,
          ])}
        </div>
      </div>
      <div className="fm-goal-bar">
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }} className="muted">
          <span>{isRare ? 'Peak score' : t.cols.length > 1 ? 'Combined' : 'Goal'}</span>
          <strong style={{ color: barVal >= goal ? 'var(--good)' : 'var(--text)' }}>{barVal} / {goal}</strong>
        </div>
        <div className="fm-goal-track">
          <div className="fm-goal-fill" style={{ width: `${Math.min(100, (barVal / goal) * 100)}%`, background: isRare ? 'linear-gradient(90deg, #14B8A6, #5EEAD4)' : 'linear-gradient(90deg, #3B82F6, #F5C451)' }} />
        </div>
      </div>
    </>
  );
}

function FastMoney({ store, P, m, me, people, name, answer }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  answer: (k: string, placeholder: string) => React.ReactNode;
}) {
  const G: string[] = m.guessers ?? []; const qs: Survey[] = m.qs; const sv = qs[m.i];
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const setM = (patch: M) => store.set(P + 'm', { ...m, ...patch });
  const who = people.map((p) => p.identity);
  const drives = m.asker === me || !who.includes(m.asker);
  const N = qs.length * G.length;
  const fa = store.get<number>(P + 'fa') ?? 0; const fp = store.get<number>(P + 'fp') ?? 0;
  const next = (nx: string) => startGame(store, 'fast-money', people, { asker: nx, guessers: who.filter((w) => w !== nx) });

  if (m.phase === 'ask') {
    const locked = G.filter((id) => store.get(`${P}guess.${m.i}.${id}`) != null);
    const allLocked = G.length > 0 && locked.length >= G.length;
    return (<>
      <span className="muted" style={{ fontSize: 13 }}>Question {m.i + 1} of {qs.length}</span>
      {m.asker === me
        ? <Secret label="Mouth silently">{sv.q}</Secret>
        : G.includes(me) ? <>{answer(`guess.${m.i}`, 'Your answer')}</> : <Big>{name(m.asker)} is asking</Big>}
      <ReadyBar people={people.filter((p) => G.includes(p.identity))} me={me} isReady={(id) => locked.includes(id)} />
      {drives && (m.i + 1 < qs.length
        ? <button className={allLocked ? 'btn btn-primary' : 'btn'} onClick={() => setM({ i: m.i + 1 })}>{allLocked ? 'Next' : `Next (${locked.length}/${G.length})`}</button>
        : <button className={allLocked ? 'btn btn-primary' : 'btn'} onClick={() => { setM({ phase: 'reveal' }); set({ fa: 0, fp: 0 }); }}>Reveal</button>)}
    </>);
  }

  const t = fmTable(store, P, m, name);
  const perRow = Math.max(1, G.length);
  const nextRowEnd = Math.min(N, (Math.floor(Math.min(fa, fp) / perRow) + 1) * perRow);
  return (<>
    <FmBoardView t={t} canEdit={drives} onEdit={(i, j, v) => set({ [`pts.${i}.${G[j]}`]: v })} />
    {drives && !t.done && (
      <Row>
        {fa < nextRowEnd
          ? <button className="btn btn-primary" onClick={() => set({ fa: nextRowEnd })}>Reveal Q{Math.ceil(nextRowEnd / perRow)} answers</button>
          : <button className="btn btn-primary" onClick={() => set({ fp: nextRowEnd })}>Reveal Q{Math.ceil(nextRowEnd / perRow)} points</button>}
        <button className="btn" onClick={() => set({ fa: N, fp: N })}>Reveal all</button>
      </Row>
    )}
    {!drives && !t.done && <span className="muted">{name(m.asker)} is revealing the board…</span>}
    {t.done && <Good>{G.length === 1
      ? (t.totals[0] >= SOLO_TARGET ? `${t.cols[0]} won with ${t.totals[0]}` : `${t.cols[0]} scored ${t.totals[0]} (${SOLO_TARGET} needed)`)
      : (() => { const w = fmWinners(t, G) ?? []; return !w.length ? 'Nobody scored' : w.length > 1 ? `Tie at ${Math.max(...t.totals)}` : `${name(w[0])} wins with ${Math.max(...t.totals)}`; })()}</Good>}
    {drives && (
      <details style={{ fontSize: 13, textAlign: 'left', maxWidth: 820, width: '100%' }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>Survey reference</summary>
        {qs.map((s, i) => <div key={i} style={{ marginTop: 6 }}><strong>{i + 1}. {s.q}</strong><div className="muted">{s.answers.map((a) => `${a.a} ${a.n}`).join(' · ')}</div></div>)}
      </details>)}
    {t.done && <Row>
      <button className="btn btn-primary" onClick={() => next(m.asker)}>Play again</button>
      {who.length > 1 && <button className="btn" onClick={() => next(who[(who.indexOf(m.asker) + 1) % who.length])}>Next asker</button>}
    </Row>}
  </>);
}

/* ---------------- Scoreboard: one point per mini game won ---------------- */

type Wins = Record<string, string>;
export function scores(store: SharedStore): { id: string; name: string; pts: number }[] {
  const from = store.get<number>('scoreFrom') ?? 0; const t = new Map<string, { id: string; name: string; pts: number }>();
  for (const [round, w] of Object.entries(store.under<Wins | null>('win.'))) {
    if (!w || Number(round) <= from) continue;
    for (const [id, nm] of Object.entries(w)) { const cur = t.get(id) ?? { id, name: nm, pts: 0 }; cur.pts++; t.set(id, cur); }
  }
  return [...t.values()].sort((a, b) => b.pts - a.pts);
}
export const scoreLine = (store: SharedStore) => scores(store).map((x) => `${x.name} ${x.pts}`).join('  ·  ');

export function Scoreboard({ store, people, compact }: { store: SharedStore; people: Person[]; compact?: boolean }) {
  const list = scores(store);
  for (const p of people) if (!list.some((x) => x.id === p.identity)) list.push({ id: p.identity, name: p.name, pts: 0 });
  const top = list[0]?.pts ?? 0;
  const reset = () => { const rounds = Object.keys(store.under('win.')).map(Number); store.set('scoreFrom', Math.max(store.get<GameRef>('game')?.round ?? 0, ...rounds, 0)); };
  return (
    <div className="sb-bar">
      {!compact && <span className="section-title">Score</span>}
      {list.map((x) => {
        const leading = top > 0 && x.pts === top;
        return (
          <span key={x.id} className={`sb-pill${leading ? ' lead' : ''}${compact ? ' compact' : ''}`}>
            <span className="host-dot" style={{ background: hostColor(x.name, x.id) }} />
            <span className="sb-name">{x.name}</span>
            <span className="sb-pts">{x.pts}</span>
          </span>
        );
      })}
      {top > 0 && !compact && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28, padding: '0 8px' }} onClick={reset}>Reset</button>}
    </div>
  );
}

function RoundWinner({ store, round, people, suggested }: { store: SharedStore; round: number; people: Person[]; suggested: string[] | null }) {
  const k = `win.${round}`; const cur = store.get<Wins | null>(k);
  const sugKey = suggested?.join(',');
  useEffect(() => {
    if (suggested && store.get(k) === undefined) store.set(k, Object.fromEntries(suggested.map((id) => [id, people.find((p) => p.identity === id)?.name ?? 'Someone'])));
  }, [sugKey, k]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (p: Person) => { const w = { ...(cur ?? {}) }; if (w[p.identity]) delete w[p.identity]; else w[p.identity] = p.name; store.set(k, w); };
  const [open, setOpen] = useState(false);
  const names = Object.values(cur ?? {});
  if (!open) return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>
      {names.length ? <span className="chip" style={{ color: 'var(--warn)', borderColor: 'rgba(251,191,36,.35)' }}>🏆 {names.join(' & ')} +1</span> : null}
      <button className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => setOpen(true)}>{names.length ? 'Edit' : '+1'}</button>
    </div>);
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', fontSize: 13 }}>
      {people.map((p) => { const on = !!cur?.[p.identity]; return (
        <button key={p.identity} className="btn" aria-pressed={on} style={{ minHeight: 30, fontSize: 13, background: on ? 'var(--accent)' : undefined, color: on ? 'var(--bg)' : undefined }} onClick={() => toggle(p)}>{p.isLocal ? 'Me' : p.name}</button>); })}
      <button className="btn btn-ghost" style={{ minHeight: 30, fontSize: 12 }} onClick={() => setOpen(false)}>Done</button>
    </div>);
}

export const imageUrl = (q: string) => `/api/image?q=${encodeURIComponent(q)}`;
function ItemPhoto({ q }: { q: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img src={imageUrl(q)} alt="" onError={() => setOk(false)} style={{ maxWidth: 'min(400px, 90%)', maxHeight: 220, objectFit: 'contain', borderRadius: 14, background: '#fff', padding: 8 }} />; // eslint-disable-line @next/next/no-img-element
}

/* ---------------- Wavelength (G31) ---------------- */

function wlScore(guess: number, target: number) {
  const d = Math.abs(guess - target);
  if (d <= 3.5) return 4;
  if (d <= 8) return 3;
  if (d <= 14) return 2;
  return 0;
}

function wlWedge(v1: number, v2: number, cx = 160, cy = 160, r = 136) {
  const a1 = Math.PI * (1 - Math.max(0, Math.min(100, v1)) / 100);
  const a2 = Math.PI * (1 - Math.max(0, Math.min(100, v2)) / 100);
  const x1 = cx + r * Math.cos(a1), y1 = cy - r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2), y2 = cy - r * Math.sin(a2);
  return `M ${cx} ${cy} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
}

function Wavelength({ store, P, m, me, people, name, setM, revealed, onReveal, onNext }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; revealed: boolean; onReveal: () => void; onNext: () => void;
}) {
  const [pos, setPos] = useState(50);
  const [clueDraft, setClueDraft] = useState('');
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const who = people.map((p) => p.identity);
  const isPsychic = m.psychic === me;
  const guessers = people.filter((p) => p.identity !== m.psychic);
  const guesses = store.under<number>(P + 'g.');
  const clue = store.get<string>(P + 'clue') ?? '';
  const myLocked = guesses[me];
  const allLocked = guessers.length > 0 && guessers.every((p) => guesses[p.identity] !== undefined);
  const showTarget = isPsychic || revealed;

  const pickOnDial = (e: React.MouseEvent<SVGSVGElement>) => {
    if (isPsychic || revealed || myLocked !== undefined) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 320 - 160;
    const y = 160 - ((e.clientY - rect.top) / rect.height) * 176;
    if (y < -12) return;
    const deg = (Math.atan2(Math.max(0, y), x) * 180) / Math.PI;
    setPos(Math.round(Math.max(0, Math.min(100, (1 - deg / 180) * 100))));
  };

  const needles: { id: string; val: number; color: string; label: string }[] = revealed
    ? Object.entries(guesses).map(([id, val]) => ({ id, val, color: hostColor(name(id), id), label: name(id) }))
    : !isPsychic
      ? [{ id: me, val: myLocked ?? pos, color: hostColor(name(me), me), label: 'You' }]
      : [];

  return (
    <div className="wl-stage">
      {!revealed && !clue && Object.keys(guesses).length === 0 && (
        <ModPicker people={people} modId={m.psychic} me={me} label="Clue" onPick={(id) => id && setM({ psychic: id })} />
      )}
      <div className="gb-turn-pill">
        <span className="host-dot" style={{ background: hostColor(name(m.psychic), m.psychic) }} />
        {isPsychic ? 'Your clue' : `${name(m.psychic)}’s clue`}
      </div>
      {clue && <Big>“{clue}”</Big>}
      {isPsychic && !clue && !revealed && (
        <form onSubmit={(e) => { e.preventDefault(); if (clueDraft.trim()) { set({ clue: clueDraft.trim() }); setClueDraft(''); } }} style={{ display: 'flex', gap: 8 }}>
          <input className="input" autoFocus placeholder="Optional written clue" value={clueDraft} onChange={(e) => setClueDraft(e.target.value)} style={{ width: 230, minHeight: 40 }} />
          <button className="btn" style={{ minHeight: 40 }}>Show</button>
        </form>
      )}
      <div className="wl-dial-wrap">
        <svg viewBox="0 0 320 176" className="wl-dial-svg" onClick={pickOnDial} style={{ cursor: !isPsychic && !revealed && myLocked === undefined ? 'pointer' : 'default' }}>
          <defs>
            <linearGradient id="wlShell" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#1E293B" />
              <stop offset="50%" stopColor="#151929" />
              <stop offset="100%" stopColor="#261A30" />
            </linearGradient>
          </defs>
          {/* Base semicircle */}
          <path d={wlWedge(0, 100)} fill="url(#wlShell)" stroke="rgba(255,255,255,0.14)" strokeWidth="2" />
          {/* Target zones (Psychic or Revealed only) */}
          {showTarget && (
            <g>
              <path d={wlWedge(m.target - 14, m.target + 14)} fill="rgba(56,189,248,0.45)" />
              <path d={wlWedge(m.target - 8, m.target + 8)} fill="rgba(255,107,61,0.72)" />
              <path d={wlWedge(m.target - 3.5, m.target + 3.5)} fill="#FFD60A" />
            </g>
          )}
          {/* Subtle dial ticks */}
          {[0, 25, 50, 75, 100].map((t) => {
            const a = Math.PI * (1 - t / 100);
            return <line key={t} x1={160 + 124 * Math.cos(a)} y1={160 - 124 * Math.sin(a)} x2={160 + 136 * Math.cos(a)} y2={160 - 136 * Math.sin(a)} stroke="rgba(255,255,255,0.3)" strokeWidth="2" />;
          })}
          {/* Player needles */}
          {needles.map((nd) => {
            const a = Math.PI * (1 - nd.val / 100);
            const tx = 160 + 128 * Math.cos(a), ty = 160 - 128 * Math.sin(a);
            return (
              <g key={nd.id}>
                <line x1="160" y1="160" x2={tx} y2={ty} stroke={nd.color} strokeWidth="4" strokeLinecap="round" />
                <circle cx={tx} cy={ty} r="6" fill={nd.color} stroke="#08090C" strokeWidth="2" />
              </g>
            );
          })}
          <circle cx="160" cy="160" r="14" fill="#F4F5F7" stroke="#08090C" strokeWidth="3" />
        </svg>
      </div>
      <div className="wl-poles">
        <div className="wl-pole left">{m.left}</div>
        <div className="wl-pole right">{m.right}</div>
      </div>
      {!isPsychic && !revealed && myLocked === undefined && (
        <>
          <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="wl-slider" aria-label="Dial position" />
          <button className="btn btn-primary" onClick={() => set({ [`g.${me}`]: pos })}>Lock needle</button>
        </>
      )}
      {!isPsychic && !revealed && myLocked !== undefined && <span className="muted" style={{ fontSize: 13 }}>Locked</span>}
      {!revealed && guessers.length > 0 && <ReadyBar people={guessers} me={me} isReady={(id) => guesses[id] !== undefined} />}
      {!revealed && (isPsychic || !who.includes(m.psychic)) && (
        <button className={allLocked ? 'btn btn-primary' : 'btn'} onClick={onReveal}>Reveal</button>
      )}
      {revealed && (
        <>
          <div className="gb-answers">
            {guessers.map((p) => {
              const gVal = guesses[p.identity];
              const pts = gVal !== undefined ? wlScore(gVal, m.target) : 0;
              return (
                <div key={p.identity} className="gb-answer-row">
                  <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
                  <strong>{p.identity === me ? 'You' : p.name}</strong>
                  <span className="gb-answer-val" style={{ color: pts === 4 ? '#FFD60A' : pts >= 2 ? 'var(--good)' : 'var(--muted)' }}>
                    {gVal === undefined ? '—' : pts === 4 ? '4 pts (Bullseye!)' : `${pts} pts`}
                  </span>
                </div>
              );
            })}
          </div>
          <button className="btn btn-primary" onClick={onNext}>Next round</button>
        </>
      )}
    </div>
  );
}

/* ---------------- 8-Seed Tournament Bracket (G32) ---------------- */

function Bracket({ store, P, m, me, people, name, setM, again }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; again: () => void;
}) {
  const [custom, setCustom] = useState<{ title: string; items: string } | null>(null);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const w = store.under<string>(P + 'w.');
  const untouched = Object.keys(w).length === 0;
  const pair = (mi: number): [string | null, string | null] => {
    if (mi < 4) return [m.items[mi * 2] ?? null, m.items[mi * 2 + 1] ?? null];
    if (mi === 4) return [w['0'] ?? null, w['1'] ?? null];
    if (mi === 5) return [w['2'] ?? null, w['3'] ?? null];
    return [w['4'] ?? null, w['5'] ?? null];
  };
  const cur = [0, 1, 2, 3, 4, 5, 6].find((i) => !w[String(i)]);
  const votes = cur !== undefined ? store.under<'a' | 'b'>(`${P}v.${cur}.`) : {};
  const myVote = votes[me];
  const aVoters = Object.entries(votes).filter(([, v]) => v === 'a').map(([id]) => id);
  const bVoters = Object.entries(votes).filter(([, v]) => v === 'b').map(([id]) => id);
  const allVoted = people.length > 0 && Object.keys(votes).length >= people.length;
  const [a, b] = cur !== undefined ? pair(cur) : [null, null];
  const roundLabel = cur === undefined ? 'Champion' : cur < 4 ? `Quarterfinal ${cur + 1}` : cur < 6 ? `Semifinal ${cur - 3}` : 'Final';
  const advance = (winner: string) => { if (cur !== undefined) set({ [`w.${cur}`]: winner }); };

  return (<>
    <Big>{m.title}</Big>
    {untouched && (
      <div className="gb-subcard" style={{ width: '100%' }}>
        <Row>
          {C.BRACKETS.map((br) => (
            <button key={br.title} className="gb-chip-btn" aria-pressed={m.title === br.title}
              onClick={() => { setCustom(null); setM({ title: br.title, items: br.items }); }}>{br.title}</button>
          ))}
          <button className="gb-chip-btn" onClick={() => setCustom(custom ? null : { title: '', items: '' })}>Custom</button>
        </Row>
        {custom && (
          <form onSubmit={(e) => {
            e.preventDefault();
            const items = custom.items.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
            if (!custom.title.trim() || items.length < 8) return;
            setM({ title: custom.title.trim(), items: items.slice(0, 8) }); setCustom(null);
          }} style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%', maxWidth: 460 }}>
            <input className="input" placeholder="Bracket title" value={custom.title} onChange={(e) => setCustom({ ...custom, title: e.target.value })} />
            <textarea className="input" rows={3} placeholder="8 contenders, separated by commas" value={custom.items} onChange={(e) => setCustom({ ...custom, items: e.target.value })} style={{ padding: '8px 12px' }} />
            <button className="btn btn-primary">Start bracket</button>
          </form>
        )}
      </div>
    )}

    {cur !== undefined && a && b ? (<>
      <span className="muted" style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase' }}>{roundLabel}</span>
      <div className="br-matchup">
        <button className={`br-card${myVote === 'a' ? ' voted' : ''}`} onClick={() => people.length === 1 ? advance(a) : set({ [`v.${cur}.${me}`]: 'a' })}>
          <span>{a}</span>
          {aVoters.length > 0 && <div style={{ display: 'flex', gap: 4 }}>{aVoters.map((id) => <span key={id} className="host-dot" title={name(id)} style={{ background: hostColor(name(id), id), width: 10, height: 10 }} />)}</div>}
        </button>
        <div className="gb-vs-badge">VS</div>
        <button className={`br-card${myVote === 'b' ? ' voted' : ''}`} onClick={() => people.length === 1 ? advance(b) : set({ [`v.${cur}.${me}`]: 'b' })}>
          <span>{b}</span>
          {bVoters.length > 0 && <div style={{ display: 'flex', gap: 4 }}>{bVoters.map((id) => <span key={id} className="host-dot" title={name(id)} style={{ background: hostColor(name(id), id), width: 10, height: 10 }} />)}</div>}
        </button>
      </div>
      {people.length > 1 && (
        <Row>
          {aVoters.length > bVoters.length && <button className={allVoted ? 'btn btn-primary' : 'btn'} onClick={() => advance(a)}>Advance {a}</button>}
          {bVoters.length > aVoters.length && <button className={allVoted ? 'btn btn-primary' : 'btn'} onClick={() => advance(b)}>Advance {b}</button>}
          {allVoted && aVoters.length === bVoters.length && (
            <>
              <button className="btn" onClick={() => advance(a)}>Pick {a}</button>
              <button className="btn" onClick={() => advance(b)}>Pick {b}</button>
              <button className="btn btn-primary" onClick={() => advance(Math.random() < 0.5 ? a : b)}>Coin flip</button>
            </>
          )}
        </Row>
      )}
    </>) : (
      <>
        <div className="gb-stamp">🏆 {w['6']}</div>
        <button className="btn btn-primary" onClick={again}>New bracket</button>
      </>
    )}

    {/* Visual 3-column tournament tree */}
    <div className="br-tree">
      {[
        { label: 'Quarterfinals', idxs: [0, 1, 2, 3] },
        { label: 'Semifinals', idxs: [4, 5] },
        { label: 'Final', idxs: [6] },
      ].map((col) => (
        <div key={col.label} className="br-col">
          <span className="br-col-label">{col.label}</span>
          {col.idxs.map((mi) => {
            const [pa, pb] = pair(mi); const win = w[String(mi)];
            return (
              <div key={mi} className={`br-pair${cur === mi ? ' live' : ''}`}>
                <div className={`br-slot${win ? (win === pa ? ' win' : ' out') : ''}`}><span>{pa ?? '—'}</span>{win && win === pa && <span>✓</span>}</div>
                <div className={`br-slot${win ? (win === pb ? ' win' : ' out') : ''}`}><span>{pb ?? '—'}</span>{win && win === pb && <span>✓</span>}</div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  </>);
}

/* ---------------- Two Truths, One Lie (G33) ---------------- */

function TwoTruths({ store, P, m, me, people, name, setM, revealed, onReveal, onNext }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; revealed: boolean; onReveal: () => void; onNext: () => void;
}) {
  const [t1, setT1] = useState(''); const [t2, setT2] = useState(''); const [lie, setLie] = useState('');
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const who = people.map((p) => p.identity);
  const cards = store.get<{ text: string; lie: boolean }[]>(P + 'cards') ?? null;
  const isSpeaker = m.speaker === me;
  const guessers = people.filter((p) => p.identity !== m.speaker);
  const votes = store.under<number>(P + 'v.');
  const myVote = votes[me];
  const allVoted = guessers.length > 0 && guessers.every((p) => votes[p.identity] !== undefined);
  const LETTERS = ['A', 'B', 'C'];

  if (!cards) {
    return (<>
      <ModPicker people={people} modId={m.speaker} me={me} label="Speaker" onPick={(id) => id && setM({ speaker: id })} />
      {isSpeaker ? (
        <form onSubmit={(e) => {
          e.preventDefault();
          if (!t1.trim() || !t2.trim() || !lie.trim()) return;
          const shuffled = C.shuffle([
            { text: t1.trim(), lie: false },
            { text: t2.trim(), lie: false },
            { text: lie.trim(), lie: true },
          ]);
          set({ cards: shuffled });
        }} style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 480 }}>
          <Big>Your stories</Big>
          <input className="input" autoFocus placeholder="Truth 1" value={t1} onChange={(e) => setT1(e.target.value)} />
          <input className="input" placeholder="Truth 2" value={t2} onChange={(e) => setT2(e.target.value)} />
          <input className="input" placeholder="The lie" value={lie} onChange={(e) => setLie(e.target.value)} style={{ borderColor: 'rgba(244,63,94,.45)' }} />
          <button className="btn btn-primary" disabled={!t1.trim() || !t2.trim() || !lie.trim()}>Shuffle & show</button>
        </form>
      ) : (
        <div className="gb-booth">
          <Big>{name(m.speaker)} is writing</Big>
          <span className="muted" style={{ fontSize: 13 }}>Two truths and one lie</span>
        </div>
      )}
    </>);
  }

  return (<>
    <div className="gb-turn-pill">
      <span className="host-dot" style={{ background: hostColor(name(m.speaker), m.speaker) }} />
      {isSpeaker ? 'Your turn' : `Spot ${name(m.speaker)}’s lie`}
    </div>
    <div className="tt-grid">
      {cards.map((c, i) => {
        const votersHere = Object.entries(votes).filter(([, idx]) => idx === i).map(([id]) => id);
        const cls = revealed ? (c.lie ? 'lie' : 'truth') : myVote === i ? 'picked' : '';
        return (
          <button key={i} type="button" disabled={isSpeaker || revealed}
            className={`tt-card ${cls}`} onClick={() => set({ [`v.${me}`]: i })}>
            <span className="tt-letter">{LETTERS[i]}</span>
            <span style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>{c.text}</span>
            {isSpeaker && !revealed && c.lie && <span className="pill" style={{ background: 'rgba(244,63,94,.25)', color: '#FDA4AF' }}>LIE</span>}
            {revealed && <span className="pill" style={{ background: c.lie ? '#E5484D' : '#10B981', color: c.lie ? '#fff' : '#052E16' }}>{c.lie ? 'LIE' : 'TRUTH'}</span>}
            {revealed && votersHere.length > 0 && (
              <div style={{ display: 'flex', gap: 4 }}>
                {votersHere.map((id) => <span key={id} className="host-dot" title={name(id)} style={{ background: hostColor(name(id), id), width: 10, height: 10 }} />)}
              </div>
            )}
          </button>
        );
      })}
    </div>
    {!revealed && guessers.length > 0 && <ReadyBar people={guessers} me={me} isReady={(id) => votes[id] !== undefined} />}
    {!revealed && (isSpeaker || !who.includes(m.speaker)) && (
      <button className={allVoted ? 'btn btn-primary' : 'btn'} onClick={onReveal}>Reveal lie</button>
    )}
    {revealed && <button className="btn btn-primary" onClick={onNext}>Next speaker</button>}
  </>);
}

/* ---------------- Hot Take (G34) ---------------- */

const STANCES = [
  { id: 'Agree', emoji: '🔥', cls: 's-agree' },
  { id: 'Mild', emoji: '👀', cls: 's-mild' },
  { id: 'Disagree', emoji: '🤨', cls: 's-disagree' },
  { id: 'Criminal', emoji: '💀', cls: 's-criminal' },
] as const;

function HotTake({ store, P, m, me, people, name, setM, revealed, onReveal, amHost, again }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; revealed: boolean; onReveal: () => void; amHost: boolean; again: () => void;
}) {
  const [custom, setCustom] = useState<string | null>(null);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const votes = store.under<string>(P + 'vote.');
  const mine = votes[me];
  const allVoted = people.length > 0 && Object.keys(votes).length >= people.length;
  const endsAt = store.get<number>(P + 'endsAt');
  const hotSeat = store.get<string>(P + 'seat');

  return (<>
    <Big>“{m.take}”</Big>
    {!revealed && Object.keys(votes).length === 0 && (
      custom === null
        ? <button type="button" className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => setCustom('')}>Custom take</button>
        : <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { setM({ take: custom.trim() }); setCustom(null); } }} style={{ display: 'flex', gap: 8 }}>
            <input className="input" autoFocus placeholder="Drop your take" value={custom} onChange={(e) => setCustom(e.target.value)} style={{ width: 280, minHeight: 38 }} />
            <button className="btn btn-primary" style={{ minHeight: 38 }}>Set</button>
          </form>
    )}
    {!revealed ? (
      <>
        <div className="ht-grid">
          {STANCES.map((s) => (
            <button key={s.id} type="button" className={`ht-btn ${s.cls}${mine === s.id ? ' picked' : ''}`} onClick={() => set({ [`vote.${me}`]: s.id })}>
              <span>{s.emoji}</span><span>{s.id}</span>
            </button>
          ))}
        </div>
        <ReadyBar people={people} me={me} isReady={(id) => votes[id] !== undefined} />
        {allVoted ? <button className="btn btn-primary" onClick={onReveal}>Reveal</button>
          : amHost && Object.keys(votes).length > 0 && <button className="btn btn-ghost" style={{ fontSize: 13 }} onClick={onReveal}>Reveal early</button>}
      </>
    ) : (
      <>
        <div className="gb-answers">
          {people.map((p) => {
            const v = votes[p.identity];
            const st = STANCES.find((x) => x.id === v);
            return (
              <div key={p.identity} className="gb-answer-row">
                <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
                <strong>{p.identity === me ? 'You' : p.name}</strong>
                <span className="gb-answer-val">{st ? `${st.emoji} ${st.id}` : '—'}</span>
              </div>
            );
          })}
        </div>
        {endsAt ? (
          <>
            {hotSeat && <div className="gb-turn-pill">🔥 {name(hotSeat)} on the hot seat</div>}
            <Timer endsAt={endsAt} totalMs={45_000} />
          </>
        ) : (
          <Row>
            {people.map((p) => (
              <button key={p.identity} className="btn" style={{ minHeight: 36, fontSize: 13 }}
                onClick={() => set({ seat: p.identity, endsAt: Date.now() + 45_000 })}>
                45s hot seat: {p.identity === me ? 'Me' : p.name}
              </button>
            ))}
          </Row>
        )}
        <button className="btn btn-primary" onClick={again}>Next take</button>
      </>
    )}
  </>);
}

/* ---------------- Secret Number (G35) ---------------- */

const SN_RANGES = [20, 50, 100, 1000] as const;

function SecretNumber({ store, P, m, me, people, name, setM, again }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string;
  setM: (patch: M) => void; again: () => void;
}) {
  const [hidden, setHidden] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const who = people.map((p) => p.identity);
  const max: number = m.max ?? 100;
  const nums: Record<string, number> = m.nums ?? {};
  const myNum = nums[me];
  const cracked = store.under<string>(P + 'rev.');
  const misses = store.under<number[]>(P + 'miss.');
  const untouched = Object.keys(cracked).length === 0 && Object.keys(misses).length === 0;
  const others = people.filter((p) => p.identity !== me);
  const allCracked = others.length > 0 && others.every((p) => !!cracked[p.identity]);

  const setRange = (nextMax: number) => {
    const nextNums = Object.fromEntries(who.map((id) => [id, 1 + Math.floor(Math.random() * nextMax)]));
    setM({ max: nextMax, nums: nextNums });
  };

  const tryGuess = (targetId: string) => {
    const raw = (drafts[targetId] ?? '').trim();
    const n = Math.floor(Number(raw));
    if (!raw || !Number.isFinite(n)) return;
    setDrafts((d) => ({ ...d, [targetId]: '' }));
    if (n === nums[targetId]) {
      set({ [`rev.${targetId}`]: me });
    } else {
      const prev = misses[targetId] ?? [];
      if (!prev.includes(n)) set({ [`miss.${targetId}`]: [...prev, n] });
    }
  };

  return (<>
    {untouched && (
      <div className="gb-modbar">
        <span className="muted" style={{ fontSize: 12, marginRight: 4 }}>Range</span>
        {SN_RANGES.map((r) => (
          <button key={r} type="button" className="gb-chip-btn" aria-pressed={max === r} onClick={() => setRange(r)}>
            1 to {r}
          </button>
        ))}
      </div>
    )}

    {/* ONLY this player sees their own secret number */}
    {myNum !== undefined && (
      <div className="sn-vault">
        <div className="gb-secret-head" style={{ width: '100%' }}>
          <span>Your number (1 to {max})</span>
          <button type="button" className="gb-mini-btn" onClick={() => setHidden((h) => !h)}>
            <Icon name={hidden ? 'eye' : 'eyeOff'} size={13} />{hidden ? 'Show' : 'Hide'}
          </button>
        </div>
        <div className="sn-num">{hidden ? '•••' : myNum}</div>
        {cracked[me]
          ? <span className="chip" style={{ color: 'var(--good)' }}>Revealed{cracked[me] !== 'self' ? ` by ${name(cracked[me])}` : ''}</span>
          : <button type="button" className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => set({ [`rev.${me}`]: 'self' })}>Reveal mine</button>}
      </div>
    )}

    {/* Other players' numbers stay completely hidden until guessed or self-revealed */}
    <div className="sn-targets">
      {others.map((p) => {
        const isOpen = !!cracked[p.identity];
        const wrong = misses[p.identity] ?? [];
        const val = drafts[p.identity] ?? '';
        return (
          <div key={p.identity} className={`sn-card${isOpen ? ' cracked' : ''}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
              <span className="host-dot" style={{ background: hostColor(p.name, p.identity) }} />
              <strong>{p.name}</strong>
            </div>
            <div className="sn-mystery">{isOpen ? nums[p.identity] : '???'}</div>
            {wrong.length > 0 && !isOpen && (
              <div className="sn-misses">
                {wrong.slice(-8).map((w) => <span key={w} className="sn-miss">{w}</span>)}
              </div>
            )}
            {isOpen ? (
              <span className="muted" style={{ fontSize: 12 }}>{cracked[p.identity] === 'self' ? 'Revealed' : `Guessed by ${cracked[p.identity] === me ? 'you' : name(cracked[p.identity])}`}</span>
            ) : (
              <form onSubmit={(e) => { e.preventDefault(); tryGuess(p.identity); }} style={{ display: 'flex', gap: 6, width: '100%' }}>
                <input className="input" inputMode="numeric" placeholder={`1 to ${max}`} value={val}
                  onChange={(e) => setDrafts((d) => ({ ...d, [p.identity]: e.target.value }))}
                  style={{ flex: 1, minWidth: 0, minHeight: 38, textAlign: 'center' }} />
                <button className="btn btn-primary" style={{ minHeight: 38, padding: '0 14px' }} disabled={!val.trim()}>Guess</button>
              </form>
            )}
          </div>
        );
      })}
    </div>

    {(allCracked || cracked[me]) && <button className="btn btn-primary" onClick={again}>New numbers</button>}
  </>);
}
