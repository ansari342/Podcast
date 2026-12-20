'use client';
import { useEffect, useState } from 'react';
import type { SharedStore } from '@/lib/sync';
import type { Person } from '@/hooks/useLiveRoom';
import { GAMES, rulesFor, type GameId } from '@/lib/games';
import * as C from '@/lib/gameContent';
import { autoPoints, matchAnswer, newFastMoneyRound, norm, simulateSurvey, SURVEYS, type Survey } from '@/lib/fastMoney';
import { isRight, newBoard, type Q5 } from '@/lib/fifthGrader';
import { BUDGET15, cheapest, GOALS15, type Category15, type Goal15 } from '@/lib/fifteen';

/**
 * Every game board (G1–G24). State lives in the shared store under `g.<round>.` so all three browsers see the same
 * board; anything one person writes (an answer, a vote, a bid) goes under its own key. Secrets (the word, the number,
 * the question) are shown only to the person who should see them, and never on the recording until revealed.
 */
type M = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type GameRef = { id: GameId; round: number };

const ids = (people: Person[]) => people.map((p) => p.identity);

function initMeta(id: GameId, people: Person[]): M {
  const who = ids(people);
  const someone = () => C.pick(who);
  switch (id) {
    case 'imposter': { const cat = C.pick(Object.keys(C.IMPOSTER)); return { phase: 'clues', cat, word: C.pick(C.IMPOSTER[cat]), imp: someone() }; }
    case 'imposter-question': { const [q, iq] = C.pick(C.IMPOSTER_QUESTIONS); const imp = someone(); return { phase: 'answer', q, iq, imp, reader: C.pick(who.filter((w) => w !== imp)) ?? imp }; }
    case 'tier-list': { const t = C.pick(C.TIER_LISTS); return { topic: t.topic, items: t.items }; }
    case 'fast-money': { const asker = someone(); return { phase: 'ask', asker, guessers: who.filter((w) => w !== asker), qs: newFastMoneyRound(5), i: 0 }; }
    case 'blind-ranking': { const t = C.pick(C.BLIND_RANKING); return { topic: t.topic, items: C.shuffle(t.items).slice(0, 8) }; }
    case 'auction-draft': { const p = C.pick(C.DRAFT_POOLS); return { phase: 'bid', cat: p.cat, pool: C.shuffle(p.items).slice(0, 5 * who.length + 3) }; }
    case 'snake-draft': return { phase: 'pick', cat: C.pick(C.SNAKE_CATEGORIES), order: C.shuffle(who), rounds: 5 };
    case 'most-likely-to': return { prompt: C.pick(C.MOST_LIKELY) };
    case 'red-green-flag': return { prompt: C.pick(C.FLAGS) };
    case 'higher-lower': return { items: C.shuffle(C.HEIGHTS), order: who };
    case 'trivia': return { ...C.pick(C.TRIVIA) };
    case 'family-feud': { const sv = simulateSurvey(C.pick(SURVEYS)); return { survey: { q: sv.q, answers: sv.answers.slice(0, 8) } }; }
    case 'fifth-grader': return { board: newBoard() };
    case 'fifteen': return { g15: C.pick(GOALS15) };
    case 'fast-money-mod': return { phase: 'play', order: C.shuffle(who), qs: newFastMoneyRound(5), turn: 0 };
    case 'rare-air': return { phase: 'play', order: C.shuffle(who), qs: newFastMoneyRound(5), turn: 0, rare: true };
    case 'thermostat': case 'thermostat-questions': return { holder: someone(), n: 1 + Math.floor(Math.random() * 10), prompts: C.shuffle(C.THERMO_PROMPTS).slice(0, 4) };
    case 'name-3-in-5': return { cats: C.shuffle(C.NAME3), order: who };
    case 'guess-the-sound': return { maker: someone(), sound: C.pick(C.SOUNDS_TO_MAKE) };
    case 'guess-who-what': return { order: C.shuffle(who) };
    case 'tell-me-without': return { describer: someone(), word: C.pick(C.TELL_WORDS), twist: C.pick(C.TELL_TWISTS) };
    case 'guess-the-price': return { ...C.pick(C.PRICES) };
  }
}

/** Start a game (or a new round of the current one). */
export function startGame(store: SharedStore, id: GameId, people: Person[], patch: M = {}) {
  const round = (store.get<GameRef>('game')?.round ?? 0) + 1;
  store.setMany({ game: { id, round }, [`g.${round}.m`]: { ...initMeta(id, people), ...patch } });
}
export const endGame = (store: SharedStore) => store.set('game', null);

const metaOf = (s: SharedStore) => { const g = s.get<GameRef>('game'); return g ? { g, m: (s.get<M>(`g.${g.round}.m`) ?? {}) } : null; };

/** G3: while the asker speaks, the guessers must not hear them (the asker is still recorded). */
export function mutedForMe(s: SharedStore, me: string): string[] {
  const x = metaOf(s); if (!x) return [];
  if (x.g.id === 'fast-money-mod' || x.g.id === 'rare-air') { // G27/G29: a player still waiting for their turn can't hear the player answering now
    const pl = fmmPlayers(x.m); const cur = pl[x.m.turn ?? 0]; const mine = pl.indexOf(me);
    return x.m.phase === 'play' && cur && mine > (x.m.turn ?? 0) ? [cur] : [];
  }
  if (x.g.id !== 'fast-money') return [];
  return x.m.phase === 'ask' && x.m.asker !== me ? [x.m.asker] : [];
}
/** G21: the sound maker's video is hidden from the guessers. */
export function hiddenForMe(s: SharedStore, me: string): string[] {
  const x = metaOf(s); if (!x || x.g.id !== 'guess-the-sound') return [];
  return !s.get(`g.${x.g.round}.revealed`) && x.m.maker !== me ? [x.m.maker] : [];
}

/** What the active video shows for the game (never a secret before the reveal). */
export function caption(s: SharedStore, people: Person[]): { title: string; big: string; lines: string[]; table?: FmTable; image?: string; score?: string } | null {
  const c = captionBody(s, people); if (!c) return null;
  const score = scoreLine(s); return score ? { ...c, score } : c;
}
function captionBody(s: SharedStore, people: Person[]): { title: string; big: string; lines: string[]; table?: FmTable; image?: string } | null {
  const x = metaOf(s); if (!x) return null;
  const { g, m } = x; const P = `g.${g.round}.`; const get = (k: string) => s.get<M>(P + k);
  const name = (id: string) => people.find((p) => p.identity === id)?.name ?? 'Someone';
  const game = GAMES.find((q) => q.id === g.id)!;
  const rev = !!get('revealed');
  switch (g.id) {
    case 'imposter': return { title: game.name, big: m.phase === 'reveal' ? `${name(m.imp)} was the imposter` : `Category: ${m.cat}`, lines: m.phase === 'reveal' ? [`The word was ${m.word}`] : [] };
    case 'imposter-question': {
      const ans = s.under<string>(P + 'ans.'); const shown = s.under<boolean>(P + 'shown.');
      const qOut = m.phase === 'question' || m.phase === 'vote' || m.phase === 'reveal';
      const lines = Object.entries(ans).filter(([id]) => qOut || shown[id]).map(([id, a]) => `${name(id)}: ${a}`);
      return { title: game.name, big: m.phase === 'answer' ? 'Answering…' : qOut ? m.q : 'What was the question?', lines: lines.concat(m.phase === 'reveal' ? [`Imposter: ${name(m.imp)} (“${m.iq}”)`] : []) };
    }
    case 'tier-list': { const pl = s.under<string>(P + 'tier.'); const all = [...m.items, ...Object.values(s.under<string>(P + 'add.'))]; return { title: `${game.name}: ${m.topic}`, big: '', lines: ['S', 'A', 'B', 'C', 'D', 'F'].map((t) => `${t}  ${all.filter((it: string) => pl[slug(it)] === t).join(' · ')}`) }; }
    case 'fast-money': return m.phase === 'ask'
      ? { title: game.name, big: `Question ${m.i + 1} of ${m.qs.length}`, lines: [`${name(m.asker)} is asking — the others can’t hear`] }
      : { title: game.name, big: '', lines: [], table: fmTable(s, P, m, name) };
    case 'fifteen': {
      const f = f15State(s, P, m, people.map((p) => p.identity));
      return { title: `${game.name}: ${f.g.goal}`, big: f.done ? 'Who pulled it off?' : f.turn ? `${name(f.turn)}’s pick` : '',
        lines: f.players.map((id) => `${name(id)} ($${f.spent(id)}): ${f.build(id).map((ii, ci) => (ii === null ? null : `${f.g.cats[ci].items[ii]} $${ii + 1}`)).filter(Boolean).join(' · ') || '—'}`) };
    }
    case 'fast-money-mod': case 'rare-air': {
      const pl = fmmPlayers(m); const cur = pl[m.turn ?? 0];
      if (m.phase === 'play') { const qi = s.get<number>(P + `q.${cur}`) ?? 0;
        return { title: game.name, big: `${name(cur)} is answering`, lines: [`Question ${qi + 1} of ${m.qs.length}: ${m.qs[qi]?.q ?? ''}`, 'Answers revealed at the end'] }; }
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
    case 'trivia': return { title: game.name, big: m.q, lines: rev ? [m.a] : [] };
    case 'guess-who-what': {
      const sec = s.under<string>(P + 's.'); const queue = s.get<string[]>(P + 'queue') ?? null;
      const t = s.get<number>(P + 'turn') ?? 0; const cur = queue?.[t];
      if (!queue || !cur) return { title: game.name, big: !queue ? 'Everyone’s picking a secret' : 'All guessed', lines: [] };
      return { title: game.name, big: s.get(P + `rev.${cur}`) ? `${name(cur)}’s was: ${sec[cur]}` : `Guess ${name(cur)}’s person or thing`, lines: ['Ask yes or no questions'] };
    }
    case 'blind-ranking': {
      const shown = s.get<number>(P + 'shown') ?? 0;
      const tiers = (id: string) => { const r = s.under<string>(`${P}t.${id}.`); return TIERS.map((t) => `${t}: ${Object.entries(r).filter(([, v]) => v === t).map(([k]) => m.items[Number(k)]).join(', ') || '—'}`).join('  '); };
      return { title: `${game.name}: ${m.topic}`, big: m.items[shown] ?? 'All placed', lines: people.map((p) => `${name(p.identity)}  ${tiers(p.identity)}`) };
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
    case 'guess-the-price': return { title: game.name, big: m.item, lines: rev ? [`$${m.price.toLocaleString()}`] : [], image: m.wiki ? imageUrl(m.wiki) : undefined };
    case 'most-likely-to': case 'red-green-flag': return { title: game.name, big: m.prompt, lines: [] };
    case 'thermostat': case 'thermostat-questions': return { title: game.name, big: rev ? `The number was ${m.n}` : `${name(m.holder)} has a number`, lines: [] };
    case 'higher-lower': { const i = s.get<number>(P + 'i') ?? 0; return { title: game.name, big: `${m.items[i].name}: ${m.items[i].value} m`, lines: [`vs ${m.items[i + 1]?.name ?? '—'}`] }; }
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
const TIER_COLORS = ['#FF7F7F', '#FFBF7F', '#FFDF7F', '#BFFF7F', '#7FBFFF', '#BF7FBF'];

function Timer({ endsAt }: { endsAt?: number }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!endsAt) return; const t = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(t); }, [endsAt]);
  if (!endsAt) return null;
  const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  return <span style={{ fontFamily: 'var(--font-head)', fontSize: 56, fontWeight: 700, color: left ? 'var(--text)' : 'var(--rec)' }}>{left}</span>;
}

const Big = ({ children }: { children: React.ReactNode }) => <div style={{ fontFamily: 'var(--font-head)', fontSize: 28, fontWeight: 600, lineHeight: 1.25 }}>{children}</div>;
const Secret = ({ children }: { children: React.ReactNode }) => <div style={{ padding: '14px 20px', borderRadius: 12, background: '#2A1A12', border: '1px solid var(--accent)', fontSize: 20, fontWeight: 600 }}>{children}</div>;
const Good = ({ children }: { children: React.ReactNode }) => <div style={{ padding: '10px 18px', borderRadius: 12, background: '#13261C', color: '#CDEFD9', fontWeight: 600, fontSize: 18 }}>{children}</div>;
const Row = ({ children }: { children: React.ReactNode }) => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>{children}</div>;

export function GameBoard({ store, me, people, isHost }: { store: SharedStore; me: string; people: Person[]; isHost: boolean }) {
  const [text, setText] = useState('');
  const x = metaOf(store); if (!x) return null;
  const { g, m } = x;
  const game = GAMES.find((q) => q.id === g.id)!;
  const P = `g.${g.round}.`;
  const get = <T = any,>(k: string) => store.get<T>(P + k); // eslint-disable-line @typescript-eslint/no-explicit-any
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const setM = (patch: M) => store.set(P + 'm', { ...m, ...patch });
  const under = <T = string,>(k: string) => store.under<T>(P + k);
  const who = ids(people);
  const name = (id: string) => people.find((p) => p.identity === id)?.name ?? 'Someone';
  const others = people.filter((p) => p.identity !== me);
  // The host is whoever pressed Play (kept across rounds); older games without one fall back to the isHost prop.
  const amHost = m.host ? m.host === me : isHost;
  const again = () => startGame(store, g.id, people, { host: m.host, ...(g.id === 'auction-draft' ? { blind: !!m.blind } : {}) });
  const revealed = !!get('revealed');
  const reveal = () => set({ revealed: true });
  const Again = <button className="btn btn-primary" onClick={again}>Next round</button>;

  const VotePeople = ({ k, among }: { k: string; among?: Person[] }) => <Vote people={among ?? people} mine={get(`${k}.${me}`)} onVote={(id) => set({ [`${k}.${me}`]: id })} />;
  const tally = (k: string) => { const t: Record<string, number> = {}; for (const v of Object.values(under(k + '.'))) t[v] = (t[v] ?? 0) + 1; return t; };
  const voted = (k: string) => Object.keys(under(k + '.')).length;
  const Answer = ({ k, placeholder, numeric }: { k: string; placeholder: string; numeric?: boolean }) =>
    <AnswerBox key={P + k} cur={get<string>(`${k}.${me}`)} placeholder={placeholder} numeric={numeric} onLock={(v) => set({ [`${k}.${me}`]: v })} />;
  const Answers = ({ k }: { k: string }) => <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{Object.entries(under(k + '.')).map(([id, a]) => <span key={id}><strong>{name(id)}</strong>: {String(a)}</span>)}</div>;
  let body: React.ReactNode;
  let winners: string[] | null = null; // set when this round has a clear winner (feeds the scoreboard)
  /** Imposter games: the group wins if the imposter got the most votes outright, otherwise the imposter wins. */
  const impWin = () => { const t = tally('vote'); const top = Math.max(0, ...Object.values(t)); const lead = Object.keys(t).filter((id) => t[id] === top);
    return top > 0 && lead.length === 1 && lead[0] === m.imp ? who.filter((id) => id !== m.imp) : [m.imp]; };
  switch (g.id) {
    case 'imposter': {
      const t = tally('vote'); if (m.phase === 'reveal') winners = impWin();
      body = (<>
        {m.phase !== 'reveal' && (m.imp === me ? <Secret>You’re the imposter. Category: {m.cat}{C.IMPOSTER_HINTS[m.word] ? <> · Hint: {C.IMPOSTER_HINTS[m.word]}</> : null}</Secret> : <Secret>Word: {m.word}</Secret>)}
        <Big>Category: {m.cat}</Big>
        {m.phase === 'clues' && (<><button className="btn btn-primary" onClick={() => setM({ phase: 'vote' })}>Start voting</button></>)}
        {m.phase === 'vote' && (<><span>Who’s the imposter? ({voted('vote')}/{who.length})</span>{VotePeople({ k: "vote",})}<button className="btn btn-primary" onClick={() => setM({ phase: 'reveal' })}>Reveal</button></>)}
        {m.phase === 'reveal' && (<><Good>{name(m.imp)} was the imposter · word: {m.word}</Good><span className="muted">{Object.entries(t).map(([id, n]) => `${name(id)} ${n}`).join(' · ')}</span>{Again}</>)}
      </>); break;
    }
    case 'imposter-question': {
      const answered = voted('ans'); const ans = under('ans.'); const shown = under<boolean>('shown.');
      const allShown = Object.keys(ans).length > 0 && Object.keys(ans).every((id) => shown[id]);
      const reader: string = m.reader ?? who.find((w) => w !== m.imp) ?? m.imp;
      const qOut = m.phase === 'question' || m.phase === 'vote' || m.phase === 'reveal';
      if (m.phase === 'reveal') winners = impWin();
      body = (<>
        {m.phase === 'answer' && (<><Secret>{m.imp === me ? m.iq : m.q}</Secret>{Answer({ k: "ans", placeholder: "Your answer",})}<span className="muted" style={{ fontSize: 13 }}>{answered}/{who.length}</span>
          {answered >= who.length || isHost ? <button className="btn btn-primary" onClick={() => setM({ phase: 'answers' })}>Reveal answers</button> : null}</>)}
        {m.phase === 'answers' && (<>
          <Big>What was the question?</Big>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 300 }}>
            {people.map((p) => { const a = ans[p.identity]; return (
              <div key={p.identity} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', borderRadius: 10, background: 'var(--panel-2)' }}>
                <strong>{p.isLocal ? 'You' : p.name}</strong>
                {a === undefined ? <span className="muted">No answer</span>
                  : shown[p.identity] ? <span style={{ fontSize: 20, fontWeight: 600 }}>{a}</span>
                  : p.identity === me ? <button className="btn btn-primary" style={{ minHeight: 34 }} onClick={() => set({ [`shown.${me}`]: true })}>Reveal my answer</button>
                  : <span className="muted">Hidden</span>}
              </div>); })}
          </div>
          {!allShown && <button className="btn" style={{ fontSize: 13, minHeight: 32 }} onClick={() => set(Object.fromEntries(Object.keys(ans).map((id) => [`shown.${id}`, true])))}>Reveal everyone’s</button>}
          {allShown && (reader === me
            ? <><Secret>Read aloud: {m.q}</Secret><button className="btn btn-primary" onClick={() => setM({ phase: 'question' })}>Show question</button></>
            : <><Good>{name(reader)} is reading the question out loud</Good><button className="btn" style={{ fontSize: 13, minHeight: 32 }} onClick={() => setM({ phase: 'question' })}>Show the question</button></>)}
        </>)}
        {qOut && (<><Big>{m.q}</Big>{Answers({ k: "ans",})}</>)}
        {m.phase === 'question' && <button className="btn btn-primary" onClick={() => setM({ phase: 'vote' })}>Vote</button>}
        {m.phase === 'vote' && (<><span>Who’s the imposter?</span>{VotePeople({ k: "vote",})}<button className="btn btn-primary" onClick={() => setM({ phase: 'reveal' })}>Reveal</button></>)}
        {m.phase === 'reveal' && (<><Good>{name(m.imp)} was the imposter — their question: “{m.iq}”</Good>{Again}</>)}
      </>); break;
    }
    case 'tier-list': {
      const pl = under('tier.'); const extra = Object.values(under('add.')); const all: string[] = [...m.items, ...extra];
      const sel = get<string>(`sel.${me}`);
            body = (<>
        <Big>{m.topic}</Big>
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {['S', 'A', 'B', 'C', 'D', 'F'].map((t, i) => (
            <div key={t} onClick={() => sel && set({ [`tier.${slug(sel)}`]: t, [`sel.${me}`]: null })} style={{ display: 'flex', gap: 6, alignItems: 'center', minHeight: 40, borderRadius: 8, background: 'var(--panel-2)', cursor: sel ? 'pointer' : 'default', outline: sel ? '1px dashed var(--accent)' : 'none' }}>
              <span style={{ width: 40, alignSelf: 'stretch', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, borderRadius: '8px 0 0 8px', color: '#111', background: ['#FF7F7F', '#FFBF7F', '#FFDF7F', '#BFFF7F', '#7FBFFF', '#BF7FBF'][i] }}>{t}</span>
              {all.filter((it) => pl[slug(it)] === t).map((it) => <span key={it} onClick={(e) => { e.stopPropagation(); set({ [`sel.${me}`]: it }); }} style={{ padding: '4px 8px', borderRadius: 6, background: sel === it ? 'var(--accent)' : 'var(--panel)', cursor: 'pointer' }}>{it}</span>)}
            </div>))}
        </div>
        <Row>{all.filter((it) => !pl[slug(it)]).map((it) => <button key={it} className="btn" style={{ minHeight: 34, background: sel === it ? 'var(--accent)' : undefined, color: sel === it ? 'var(--bg)' : undefined }} onClick={() => set({ [`sel.${me}`]: sel === it ? null : it })}>{it}</button>)}</Row>
        <span className="muted" style={{ fontSize: 13 }}>{sel ? `Now tap a tier for “${sel}”` : 'Tap an item, then a tier.'}</span>
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { set({ [`add.${Date.now()}`]: text.trim() }); setText(''); } }} style={{ display: 'flex', gap: 8 }}>
          <input className="input" placeholder="Add an item" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn">Add</button>
        </form>
        <button className="btn" onClick={again}>New topic</button>
      </>); break;
    }
    case 'fast-money': {
      if (m.phase === 'reveal') winners = fmWinners(fmTable(store, P, m, name), m.guessers ?? []);
      body = <FastMoney store={store} P={P} m={m} me={me} people={people} name={name} answer={(k, ph) => Answer({ k, placeholder: ph })} />; break;
    }
    case 'fifteen': {
      winners = f15Winners(store, P, m, who);
      body = <Fifteen store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={again} />; break;
    }
    case 'fast-money-mod': case 'rare-air': {
      if (m.phase === 'results') winners = fmmWinners(fmmTable(store, P, m, name), fmmPlayers(m), !!m.rare);
      body = <ModFastMoney store={store} P={P} m={m} me={me} people={people} name={name} setM={setM} again={again} />; break;
    }
    case 'blind-ranking': {
      // Items come out one at a time; everyone drops each into a tier (S–F) without knowing what's next. No moving later.
      const shown = get<number>('shown') ?? 0; const item = m.items[shown] as string | undefined;
      const mine = under<string>(`t.${me}.`);
      const placedCur = item !== undefined && mine[String(shown)] !== undefined;
      const placedBy = people.filter((p) => item !== undefined && get(`t.${p.identity}.${shown}`) !== undefined).length;
      body = (<>
        <Big>{m.topic}</Big>
        {item !== undefined ? (<><span className="muted" style={{ fontSize: 13 }}>Item {shown + 1} of {m.items.length} · you can’t move it later</span><Secret>{item}</Secret>
          {!placedCur ? <Row>{TIERS.map((t, i) => <button key={t} className="btn" style={{ minWidth: 48, fontWeight: 800, background: TIER_COLORS[i], color: '#111' }} onClick={() => set({ [`t.${me}.${shown}`]: t })}>{t}</button>)}</Row>
            : <span className="muted">Placed in {mine[String(shown)]}. {placedBy}/{people.length} placed.</span>}
          <button className="btn btn-primary" onClick={() => set({ shown: shown + 1 })}>Next item</button></>) : <Good>All {m.items.length} placed</Good>}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${people.length}, minmax(0,1fr))`, gap: 12, width: '100%' }}>
          {people.map((p) => { const r = under<string>(`t.${p.identity}.`); return (
            <div key={p.identity} className="panel" style={{ padding: 10, background: 'var(--panel-2)', display: 'flex', flexDirection: 'column', gap: 3 }}><strong>{p.isLocal ? 'You' : p.name}</strong>
              {TIERS.map((t, i) => (
                <div key={t} style={{ display: 'flex', gap: 6, alignItems: 'stretch', minHeight: 28, borderRadius: 6, background: 'var(--panel)' }}>
                  <span style={{ width: 28, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, borderRadius: '6px 0 0 6px', color: '#111', background: TIER_COLORS[i] }}>{t}</span>
                  <span style={{ fontSize: 13, alignSelf: 'center', textAlign: 'left' }}>{Object.entries(r).filter(([, v]) => v === t).map(([k]) => m.items[Number(k)]).join(' · ')}</span>
                </div>))}
            </div>); })}
        </div>
        {item === undefined && Again}
      </>); break;
    }
    case 'auction-draft': {
      const a = auctionState(store, P, m, auctionBidders(m, who));
      body = (<>
        <Auction store={store} P={P} m={m} me={me} people={people} name={name} amHost={amHost} setM={setM} />
        {a.done && (<><span>Best list?</span>{VotePeople({ k: "vote", among: people.filter((p) => auctionBidders(m, who).includes(p.identity)) })}{voted('vote') > 0 && <span className="muted">{Object.entries(tally('vote')).map(([id, n]) => `${name(id)} ${n}`).join(' · ')}</span>}{Again}</>)}
      </>); break;
    }
    case 'snake-draft': {
      const picks = under<{ by: string; text: string }>('pick.');
      const n = Object.keys(picks).length; const total = m.rounds * m.order.length;
      const roundIdx = Math.floor(n / m.order.length); const pos = n % m.order.length;
      const turn = m.order[roundIdx % 2 === 0 ? pos : m.order.length - 1 - pos];
            body = (<>
        <Big>{m.cat}</Big>
        {n < total ? (turn === me
          ? <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { set({ [`pick.${String(n).padStart(3, '0')}`]: { by: me, text: text.trim() } }); setText(''); } }} style={{ display: 'flex', gap: 8 }}>
              <input className="input" autoFocus placeholder="Your pick" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn btn-primary">Pick</button></form>
          : <span>{name(turn)} is picking… (round {roundIdx + 1} of {m.rounds})</span>) : <Good>Draft complete</Good>}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${m.order.length}, minmax(0,1fr))`, gap: 12, width: '100%' }}>
          {m.order.map((id: string) => (<div key={id} className="panel" style={{ padding: 10, background: 'var(--panel-2)', outline: id === turn && n < total ? '1px solid var(--accent)' : 'none' }}>
            <strong>{id === me ? 'You' : name(id)}</strong>
            {Object.values(picks).filter((p) => p.by === id).map((p, i) => <div key={i} style={{ fontSize: 14 }}>{i + 1}. {p.text}</div>)}
          </div>))}
        </div>
        {n >= total && (<><span>Best list?</span>{VotePeople({ k: "vote",})}{Again}</>)}
      </>); break;
    }
    case 'most-likely-to': {
      const t = tally('vote');
      body = (<><Big>{m.prompt}</Big>{VotePeople({ k: "vote",})}<span className="muted">{voted('vote')}/{who.length} voted</span>
        {revealed ? <Good>{Object.entries(t).sort((a, b) => b[1] - a[1]).map(([id, n]) => `${name(id)} ${n}`).join(' · ')}</Good> : <button className="btn btn-primary" onClick={reveal}>Reveal</button>}
        {Again}</>); break;
    }
    case 'red-green-flag': {
      const mine = get(`vote.${me}`); const t = tally('vote');
      body = (<><Big>{m.prompt}</Big>
        <Row>{(['red', 'green'] as const).map((c) => <button key={c} className="btn" onClick={() => set({ [`vote.${me}`]: c })} style={{ minWidth: 140, background: c === 'red' ? (mine === c ? '#F0524F' : '#3A1E1E') : (mine === c ? '#7FD6A4' : '#1B3326'), color: mine === c ? '#111' : 'var(--text)', fontWeight: 600 }}>{c === 'red' ? 'Red flag' : 'Green flag'}</button>)}</Row>
        <span className="muted">{voted('vote')}/{who.length} voted</span>
        {revealed ? <Good>{Object.entries(under('vote.')).map(([id, c]) => `${name(id)}: ${c}`).join(' · ')}{t.red && t.green ? ' — split! 30 seconds to argue.' : ''}</Good> : <button className="btn btn-primary" onClick={reveal}>Reveal</button>}
        {Again}</>); break;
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
      body = (<>
        
        {last && <span style={{ color: last.ok ? 'var(--good)' : 'var(--rec)' }}>{last.ok ? 'Correct' : 'Wrong'} — {m.items[i].name} is {last.v} m</span>}
        {b ? (<><Big>{a.name}: {a.value} m</Big><span>vs</span><Big>{b.name}</Big>
          {turn === me || people.length === 1 ? <Row><button className="btn btn-primary" onClick={() => guess(true)}>Higher</button><button className="btn btn-primary" onClick={() => guess(false)}>Lower</button></Row>
            : <span>{name(turn)}’s turn · streak {streak}</span>}</>) : <Good>Out of items</Good>}
        <span className="muted">Best streaks: {people.map((p) => `${p.isLocal ? 'You' : p.name} ${best[p.identity] ?? 0}`).join(' · ')}</span>
        {!b && Again}
      </>); break;
    }
    case 'family-feud': { const f = feudState(store, P, m, who); winners = feudWinners(f); body = (<><FamilyFeud store={store} P={P} m={m} me={me} people={people} name={name} />{f.over && Again}</>); break; }
    case 'fifth-grader': { const f = fifthState(store, P, m, who); winners = fifthWinners(f, who); body = (<><FifthGrader store={store} P={P} m={m} me={me} people={people} name={name} />{f.done && Again}</>); break; }
    case 'trivia': {
      const closest = () => { if (m.n === undefined) return null; const g2 = Object.entries(under('guess.')).map(([id, v]) => [id, Math.abs(parseFloat(String(v).replace(/[^0-9.-]/g, '')) - m.n)] as const).filter(([, d]) => !Number.isNaN(d)).sort((x2, y) => x2[1] - y[1]); return g2[0]?.[0]; };
      const w = revealed ? closest() : null; if (w) winners = [w];
      body = (<><Big>{m.q}</Big>{people.length > 1 && Answer({ k: "guess", placeholder: "Your guess", numeric: m.n !== undefined,})}
        {revealed && (<><Good>{m.a}</Good>{Answers({ k: "guess",})}{w && <span>Closest: <strong>{name(w)}</strong></span>}</>)}
        <Row>{!revealed && <button className="btn btn-primary" onClick={reveal}>Reveal answer</button>}<button className="btn" onClick={again}>Next question</button></Row></>); break;
    }
    case 'thermostat': case 'thermostat-questions': {
      const holder = m.holder === me;
      body = (<>
        {holder ? <Secret>Your number: {m.n}</Secret> : <Big>{name(m.holder)} has a secret number from 1 to 10</Big>}
        {g.id === 'thermostat' ? <span className="muted">{holder ? 'Show it with your face and body — no words, no numbers.' : 'Read them and guess.'}</span>
          : <><span className="muted">{holder ? 'Answer each question at the level of your number (1 = worst, 10 = best).' : 'Ask questions like these, then guess:'}</span><Row>{m.prompts.map((p: string) => <span key={p} className="btn" style={{ minHeight: 32, cursor: 'default' }}>{p}</span>)}</Row></>}
        {!holder && Answer({ k: "guess", placeholder: "1–10", numeric: true,})}
        {revealed ? <><Good>The number was {m.n}</Good>{Answers({ k: "guess",})}</> : <button className="btn btn-primary" onClick={reveal}>Reveal number</button>}
        {Again}
      </>); break;
    }
    case 'name-3-in-5': {
      const k = get<number>('k') ?? 0; const turn = m.order[k % m.order.length]; const cat = m.cats[k % m.cats.length];
      const endsAt = get<number>('endsAt'); const score = under<number>('score.');
      body = (<>
        <span className="muted">{turn === me ? 'Your turn' : `${name(turn)}’s turn`}</span><Big>{cat}</Big>
        {endsAt ? <Timer endsAt={endsAt} /> : <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 5000 })}>Go (5 seconds)</button>}
        {endsAt && turn !== me && <Row><button className="btn" onClick={() => set({ [`score.${turn}`]: (score[turn] ?? 0) + 1, k: k + 1, endsAt: null })}>Got all 3 ✓</button><button className="btn" onClick={() => set({ k: k + 1, endsAt: null })}>Missed ✗</button></Row>}
        <span className="muted">{people.map((p) => `${p.isLocal ? 'You' : p.name} ${score[p.identity] ?? 0}`).join(' · ')}</span>
      </>); break;
    }
    case 'guess-who-what': {
      // G30: everyone types a secret person or thing; then, one at a time, the others ask yes/no questions out loud to guess it.
      // The turn order is frozen when guessing starts (queue), and reveals are kept per person, so someone leaving or
      // typing late can't shift whose secret is shown.
      const sec = under('s.'); const order = ((m.order ?? []) as string[]).filter((id) => who.includes(id));
      const ready = order.filter((id) => sec[id]);
      const queue = get<string[]>('queue') ?? null;
      const t = get<number>('turn') ?? 0; const cur = queue?.[t]; const rev = !!(cur && get(`rev.${cur}`));
      const gone = !!cur && !who.includes(cur);
      body = !queue ? (<>
        <Big>Think of a person or a thing</Big>
        <span className="muted">Type it in secret — the others will ask yes or no questions to guess it.</span>
        {Answer({ k: 's', placeholder: 'A person or a thing' })}
        <span className="muted" style={{ fontSize: 13 }}>{people.map((p) => `${p.isLocal ? 'You' : p.name} ${sec[p.identity] ? '✓' : '…'}`).join(' · ')}</span>
        <button className="btn btn-primary" disabled={ready.length < 1} onClick={() => set({ queue: ready, turn: 0 })}>{ready.length >= who.length ? 'Start guessing' : `Start with ${ready.length}/${who.length} in`}</button>
      </>) : !cur ? (<><Good>Everyone’s been guessed</Good>{Again}</>) : (<>
        <span className="muted">{t + 1} of {queue.length}{gone ? ` · ${name(cur)} left` : ''}</span>
        {cur === me ? <><Big>Your turn to be guessed</Big>{!rev && <Secret>{sec[cur]}</Secret>}<span className="muted">Answer their questions with yes or no.</span></>
          : <Big>Guess {name(cur)}’s person or thing</Big>}
        {!rev && cur !== me && <span className="muted">Ask yes or no questions out loud.</span>}
        {rev ? <Good>{name(cur)}’s was: {sec[cur]}</Good> : <button className="btn" onClick={() => set({ [`rev.${cur}`]: true })}>Reveal</button>}
        {(rev || gone) && <button className="btn btn-primary" onClick={() => set({ turn: t + 1 })}>{t + 1 < queue.length ? `Next: ${name(queue[t + 1])}` : 'Done'}</button>}
      </>); break;
    }
    case 'guess-the-sound': {
      const maker = m.maker === me; const endsAt = get<number>('endsAt');
      body = (<>
        {maker ? <><Secret>Make the sound of: {m.sound}</Secret></> : <Big>Listen to {name(m.maker)}…</Big>}
        {endsAt ? <Timer endsAt={endsAt} /> : maker && <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 3000 })}>Go (3 seconds)</button>}
        {!maker && Answer({ k: "guess", placeholder: "What was it?",})}
        {revealed ? <><Good>{m.sound}</Good>{Answers({ k: "guess",})}</> : <button className="btn" onClick={reveal}>Reveal</button>}
        {Again}
      </>); break;
    }
    case 'tell-me-without': {
      const d = m.describer === me; const endsAt = get<number>('endsAt');
      body = (<>
        <span className="muted">Rule: <strong style={{ color: 'var(--text)' }}>{m.twist}</strong></span>
        {d ? <Secret>Describe: {m.word}</Secret> : <Big>{name(m.describer)} is describing</Big>}
        {endsAt ? <Timer endsAt={endsAt} /> : <button className="btn btn-primary" onClick={() => set({ endsAt: Date.now() + 60000 })}>Start 60 seconds</button>}
        {revealed ? <Good>{m.word}</Good> : <button className="btn" onClick={reveal}>Got it / reveal</button>}
        {Again}
      </>); break;
    }
    case 'guess-the-price': {
      const parsed = Object.entries(under('guess.')).map(([id, v]) => [id, parseFloat(String(v).replace(/[^0-9.]/g, ''))] as const).filter(([, n]) => !Number.isNaN(n));
      const win = parsed.filter(([, n]) => n <= m.price).sort((a, b) => b[1] - a[1])[0];
      if (revealed) winners = win ? [win[0]] : [];
      body = (<>{m.wiki && <ItemPhoto q={m.wiki} />}<Big>{m.item}</Big>
        {Answer({ k: "guess", placeholder: "$", numeric: true,})}
        {revealed ? <><Good>${m.price.toLocaleString()}</Good>{Answers({ k: "guess",})}<span>{win ? <>Closest without going over: <strong>{name(win[0])}</strong></> : 'Everyone went over'}</span></> : <button className="btn btn-primary" onClick={reveal}>Reveal price</button>}
        {Again}</>); break;
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, textAlign: 'center', width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, color: 'var(--accent-text)' }}>{game.name.toUpperCase()}</span>
        <span title={rulesFor(game, people.length)} aria-label="Rules" style={{ cursor: 'help', width: 18, height: 18, borderRadius: 9, border: '1px solid var(--line)', fontSize: 11, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>i</span>
        <span style={{ flex: 1 }} />
        <Scoreboard store={store} people={people} compact />
        {isHost && <button className="btn btn-ghost" aria-label="End game" title="End game" style={{ minHeight: 28, padding: '0 8px', fontSize: 18 }} onClick={() => endGame(store)}>×</button>}
      </div>
      {body}
      <RoundWinner key={g.round} store={store} round={g.round} people={people} suggested={winners} />
    </div>
  );
}

function Vote({ people, mine, onVote }: { people: Person[]; mine?: string; onVote: (id: string) => void }) {
  return <Row>{people.map((p) => (
    <button key={p.identity} className="btn" aria-pressed={mine === p.identity} style={{ background: mine === p.identity ? 'var(--accent)' : undefined, color: mine === p.identity ? 'var(--bg)' : undefined }} onClick={() => onVote(p.identity)}>{p.isLocal ? 'Me' : p.name}</button>
  ))}</Row>;
}

function AnswerBox({ cur, placeholder, numeric, onLock }: { cur?: string; placeholder: string; numeric?: boolean; onLock: (v: string) => void }) {
  const [v, setV] = useState('');
  if (cur !== undefined && cur !== null) return <span className="muted">Locked in: <strong style={{ color: 'var(--text)' }}>{cur}</strong></span>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) onLock(v.trim()); }} style={{ display: 'flex', gap: 8 }}>
      <input className="input" autoFocus inputMode={numeric ? 'decimal' : undefined} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} style={{ width: 260 }} />
      <button className="btn btn-primary">Lock in</button>
    </form>);
}

/* ---------------- Auction draft (G17) ---------------- */

const BUDGET = 20, SLOTS = 5;
/* ---------------- Family Feud (G25) ---------------- */

/** With 3+ people the host (whoever pressed Play) runs the board and doesn't guess; with 2 both guess. Keys under g.<round>.:
 *  rev.<i> = who got answer i ('host' for flips at the end), x.<id> = strikes, t = turn counter, last = last guess, end = board shown. */
const feudHost = (m: M, who: string[]): string | null => (m.host && who.length >= 3 && who.includes(m.host) ? m.host : null);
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

function FamilyFeud({ store, P, m, me, people, name }: { store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string }) {
  const [guess, setGuess] = useState('');
  const who = people.map((p) => p.identity);
  const f = feudState(store, P, m, who);
  const sv = m.survey as Survey;
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const amHost = f.host === me;
  const hit = (i: number, by: string, g: string) => set({ [`rev.${i}`]: by, t: f.t + 1, last: { by, guess: g, hit: i } });
  const miss = (by: string, g: string) => set({ [`x.${by}`]: f.strikes(by) + 1, t: f.t + 1, last: { by, guess: g, hit: -1 } });
  const submit = () => {
    const g = guess.trim(); if (!g || f.turn !== me) return; setGuess('');
    const i = matchAnswer(g, sv);
    if (i >= 0 && !f.rev[String(i)]) hit(i, me, g); else miss(me, g);
  };
  const winners = feudWinners(f); const top = Math.max(0, ...f.players.map(f.score));
  return (<>
    <Big>{sv.q}</Big>
    <span className="muted" style={{ fontSize: 13 }}>Survey of 200 people · top {sv.answers.length} answers on the board{f.host ? ` · ${amHost ? 'You’re hosting' : `${name(f.host)} is hosting`}` : ''}</span>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, width: '100%', maxWidth: 560, padding: 12, borderRadius: 14, background: '#0B2A6B', border: '2px solid #F2C14E' }}>
      {sv.answers.map((x, i) => { const by = f.rev[String(i)]; const shown = !!by || f.over; const canFlip = amHost && !by && !f.over;
        return (
          <button key={i} disabled={!canFlip} onClick={() => f.turn && hit(i, f.turn, x.a)} title={canFlip ? `Flip for ${f.turn ? name(f.turn) : ''}` : undefined}
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 44, padding: '6px 12px', borderRadius: 8, border: '1px solid #3B6FD8', cursor: canFlip ? 'pointer' : 'default',
              background: shown ? '#1E5BD6' : '#123C94', color: '#fff', fontWeight: 700, fontSize: 16, textAlign: 'left', opacity: f.over && !by ? 0.7 : 1 }}>
            {shown ? <><span>{x.a}{by && by !== 'host' && <span style={{ fontWeight: 400, fontSize: 12, opacity: 0.8 }}> · {name(by)}</span>}</span><span>{x.n}</span></>
              : amHost ? <><span style={{ opacity: 0.55, fontWeight: 500 }}>{i + 1}. {x.a}</span><span style={{ opacity: 0.55 }}>{x.n}</span></>
              : <span style={{ margin: '0 auto', fontSize: 20 }}>{i + 1}</span>}
          </button>); })}
    </div>
    {f.last && <span style={{ color: f.last.hit >= 0 ? 'var(--good)' : 'var(--rec)' }}>{name(f.last.by)}: “{f.last.guess}” {f.last.hit >= 0 ? `— #${f.last.hit + 1} on the board!` : '— ✗'}</span>}
    {!f.over && f.turn && (f.turn === me
      ? <form onSubmit={(e) => { e.preventDefault(); submit(); }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <input className="input" placeholder="Your answer" value={guess} onChange={(e) => setGuess(e.target.value)} autoFocus style={{ width: 220 }} /><button className="btn btn-primary">Guess</button>
        </form>
      : <span>{name(f.turn)}’s turn{amHost ? ' — tap their answer on the board if they say it out loud' : ''}</span>)}
    {amHost && !f.over && (<Row>
      {f.turn && <button className="btn" onClick={() => miss(f.turn!, '(said out loud)')}>✗ Strike {name(f.turn)}</button>}
      <button className="btn" onClick={() => set({ t: f.t + 1 })}>Skip turn</button>
      <button className="btn" onClick={() => set({ end: true })}>Show the board</button>
    </Row>)}
    <span className="muted">{f.players.map((id) => `${id === me ? 'You' : name(id)} ${f.score(id)}${f.strikes(id) ? ' ' + '✗'.repeat(f.strikes(id)) : ''}`).join(' · ')}</span>
    {f.over && <Good>{winners?.length ? `${winners.map(name).join(' & ')} win${winners.length > 1 ? '' : 's'} with ${top}` : 'Nobody scored'}</Good>}
  </>);
}
function feudWinners(f: ReturnType<typeof feudState>) { const top = Math.max(0, ...f.players.map(f.score)); return f.over && top > 0 ? f.players.filter((id) => f.score(id) === top) : null; }
function fifthWinners(f: ReturnType<typeof fifthState>, who: string[]) { const top = Math.max(0, ...who.map(f.score)); return f.done && top > 0 ? who.filter((id) => f.score(id) === top) : null; }

/* ---------------- Are You Smarter Than a 5th Grader? (G26) ---------------- */

const GRADE: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th' };
/** Keys under g.<round>.: cur (question up now), ans.<i>.<id> (locked answers, shown at the reveal), rev.<i>, ok.<i>.<id>
 *  (a hand-flipped mark), n (questions picked so far, for the picking turn), peek.<id> = {i, of}, copy.<id> = i. */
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

function FifthGrader({ store, P, m, me, people, name }: { store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string }) {
  const [draft, setDraft] = useState('');
  const who = people.map((p) => p.identity);
  const f = fifthState(store, P, m, who);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const get = <T,>(k: string) => store.get<T>(P + k);
  const cur = f.cur; const q = cur != null ? f.board[cur] : null;
  const answers = cur != null ? f.ans(cur) : {};
  const mine = answers[me];
  const peek = get<{ i: number; of: string } | null>(`peek.${me}`) ?? null;
  const copied = get<number | null>(`copy.${me}`);
  const lockedOthers = people.filter((p) => p.identity !== me && answers[p.identity] !== undefined);
  const allIn = who.every((id) => answers[id] !== undefined);
  const winners = fifthWinners(f, who); const top = Math.max(0, ...who.map(f.score));
  const scores = <span className="muted">{people.map((p) => `${p.identity === me ? 'You' : p.name} ${f.score(p.identity)}`).join(' · ')}</span>;

  let body: React.ReactNode;
  if (!q) {
    body = (<>
      {f.done ? <Big>Final scores</Big> : <Big>{f.picker === me ? 'Pick a question' : `${name(f.picker)} is picking a question`}</Big>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, width: '100%', maxWidth: 520 }}>
        {f.board.map((b, i) => { const used = f.revealed(i); const canPick = !used && (f.picker === me || people.length === 1);
          return (
            <button key={i} className="btn" disabled={!canPick} onClick={() => { set({ cur: i, n: f.n + 1 }); setDraft(''); }}
              style={{ minHeight: 48, justifyContent: 'space-between', display: 'flex', opacity: used ? 0.35 : 1, textDecoration: used ? 'line-through' : 'none' }}>
              <span><strong>{GRADE[b.grade]} Grade</strong> {b.subject}</span><span className="muted">{b.grade} pt{b.grade > 1 ? 's' : ''}</span>
            </button>); })}
      </div>
      {scores}
      {f.done && <Good>{winners?.length ? `${winners.map(name).join(' & ')} ${winners.length > 1 ? 'are' : 'is'} smarter than a 5th grader — ${top} pts` : 'Everybody got schooled'}</Good>}
    </>);
  } else if (!f.revealed(cur!)) {
    body = (<>
      <span className="muted">{GRADE[q.grade]} Grade {q.subject} · {q.grade} pt{q.grade > 1 ? 's' : ''}</span>
      <Big>{q.q}</Big>
      {mine !== undefined ? <span className="muted">Locked in: <strong style={{ color: 'var(--text)' }}>{mine}</strong>{copied === cur ? ' (copied)' : ''}</span>
        : <form onSubmit={(e) => { e.preventDefault(); const v = draft.trim(); if (v) { set({ [`ans.${cur}.${me}`]: v }); setDraft(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <input className="input" placeholder="Your answer" value={draft} onChange={(e) => setDraft(e.target.value)} style={{ width: 220 }} /><button className="btn btn-primary">Lock in</button>
          </form>}
      {peek && peek.i === cur && answers[peek.of] !== undefined && <Secret>You peeked: {name(peek.of)} said “{answers[peek.of]}”</Secret>}
      {mine === undefined && people.length > 1 && (<Row>
        {!peek && lockedOthers.map((p) => <button key={'p' + p.identity} className="btn" onClick={() => set({ [`peek.${me}`]: { i: cur, of: p.identity } })}>👀 Peek at {p.name}</button>)}
        {copied == null && lockedOthers.map((p) => <button key={'c' + p.identity} className="btn" onClick={() => set({ [`copy.${me}`]: cur, [`ans.${cur}.${me}`]: answers[p.identity] })}>📋 Copy {p.name}</button>)}
        {(!peek || copied == null) && !lockedOthers.length && <span className="muted" style={{ fontSize: 13 }}>Peek and Copy unlock once someone locks in{peek ? '' : ' · Peek left'}{copied == null ? ' · Copy left' : ''}</span>}
      </Row>)}
      <span className="muted" style={{ fontSize: 13 }}>{people.map((p) => `${p.identity === me ? 'You' : p.name} ${answers[p.identity] !== undefined ? '✓' : '…'}`).join(' · ')}</span>
      <button className="btn btn-primary" onClick={() => set({ [`rev.${cur}`]: true })}>{allIn ? 'Reveal answer' : 'Reveal now'}</button>
    </>);
  } else {
    body = (<>
      <span className="muted">{GRADE[q.grade]} Grade {q.subject}</span>
      <Big>{q.q}</Big>
      <Good>{q.a}</Good>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 280 }}>
        {people.map((p) => { const a = answers[p.identity]; const ok = f.right(cur!, p.identity); return (
          <button key={p.identity} className="btn" title="Tap to flip right/wrong" onClick={() => set({ [`ok.${cur}.${p.identity}`]: !ok })}
            style={{ justifyContent: 'space-between', display: 'flex', gap: 10 }}>
            <span><strong>{p.identity === me ? 'You' : p.name}</strong>: {a ?? <span className="muted">no answer</span>}</span>
            <span style={{ color: ok ? 'var(--good)' : 'var(--rec)' }}>{ok ? `✓ +${q.grade}` : '✗'}</span>
          </button>); })}
      </div>
      <span className="muted" style={{ fontSize: 12 }}>Marked wrong but it’s right? Tap it.</span>
      {scores}
      <button className="btn btn-primary" onClick={() => set({ cur: null })}>Back to the board</button>
    </>);
  }
  return <>{body}</>;
}

type Won = { by: string; price: number };
/** With 3+ people the host is the moderator: puts items up, sells them, doesn't bid. With 2, the host bids too. */
const auctionMod = (m: M, who: string[]): string | null => (m.host && who.length >= 3 && who.includes(m.host) ? m.host : null);
const auctionBidders = (m: M, who: string[]) => { const mod = auctionMod(m, who); return who.filter((id) => id !== mod); };

/** Shared auction facts, used by the board and the episode-video caption. Keys under g.<round>.:
 *  cur (index of the item up now), won.<i> = {by, price}, bid.<i>.<id> (live bids, public),
 *  sb.<i>.<id> (blind sealed bids, hidden until the host reveals), last = most recent sale. */
function auctionState(s: SharedStore, P: string, m: M, who: string[]) {
  const won = s.under<Won>(P + 'won.');
  const mine = (id: string) => Object.entries(won).filter(([, w]) => w.by === id);
  const spent = (id: string) => mine(id).reduce((a, [, w]) => a + w.price, 0);
  const count = (id: string) => mine(id).length;
  const left = (id: string) => BUDGET - spent(id);
  /** Most you can bid and still afford $1 for each empty slot after this one. */
  const maxBid = (id: string) => left(id) - Math.max(0, SLOTS - 1 - count(id));
  const items = (id: string) => mine(id).map(([i, w]) => ({ i, item: m.pool[Number(i)] as string, price: w.price }));
  const cur = s.get<number | null>(P + 'cur') ?? null;
  const bidders = who.filter((id) => count(id) < SLOTS);
  const live = cur != null ? s.under<number>(`${P}bid.${cur}.`) : {};
  const sealed = cur != null ? s.under<number>(`${P}sb.${cur}.`) : {};
  const top = Object.entries(live).sort((a, b) => b[1] - a[1])[0] as [string, number] | undefined;
  const last = s.get<{ item: string; by: string; price: number; bids?: Record<string, number> } | null>(P + 'last') ?? null;
  const done = who.length > 0 && (who.every((id) => count(id) >= SLOTS) || (m.pool as string[]).every((_, i) => won[String(i)]));
  return { won, spent, count, left, maxBid, items, cur, bidders, live, sealed, top, last, done };
}

function Auction({ store, P, m, me, people, name, amHost, setM }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; amHost: boolean; setM: (patch: M) => void;
}) {
  const [amt, setAmt] = useState('');
  const [err, setErr] = useState('');
  const [to, setTo] = useState<string | null>(null); // who the moderator is selling to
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
  const host: string | undefined = m.host;
  const check = (raw: string, min = 1): number | null => {
    const n = Math.floor(Number(raw.replace(/[$,\s]/g, '')));
    if (!raw.trim() || !Number.isFinite(n)) { setErr('Enter a dollar amount'); return null; }
    if (n < min) { setErr(`At least $${min}`); return null; }
    if (n > max) { setErr(`You can go up to $${max} (you need $1 for each empty slot)`); return null; }
    setErr(''); return n;
  };
  const sell = (by: string, price: number, bids?: Record<string, number>) => {
    set({ [`won.${cur}`]: { by, price }, cur: null, last: { item, by, price, ...(bids ? { bids } : {}) } });
    setAmt(''); setErr(''); setTo(null); setPrice('');
  };
  const putUp = (i: number) => { set({ cur: i, last: null, tie: null }); setAmt(''); setErr(''); setTo(null); setPrice(''); };
  // The moderator (or, with two people, the host) decides who won each item and for how much.
  const seller = amMod || (!mod && amHost);
  const buyer = to && a.bidders.includes(to) ? to : (!m.blind && a.top ? a.top[0] : null);
  const sellTo = () => {
    if (!buyer) { setErr('Pick who won it'); return; }
    const raw = price || (!m.blind && a.top && a.top[0] === buyer ? String(a.top[1]) : '');
    const n = Math.floor(Number(raw.replace(/[$,\s]/g, '')));
    if (!raw.trim() || !Number.isFinite(n) || n < 1) { setErr('Enter what they paid'); return; }
    const cap = a.maxBid(buyer);
    if (n > cap) { setErr(`${name(buyer)} can pay up to $${cap} (they need $1 for each empty slot)`); return; }
    sell(buyer, n, m.blind && Object.keys(a.sealed).length ? a.sealed : undefined);
  };
  const SellBox = seller && (
    <form onSubmit={(e) => { e.preventDefault(); sellTo(); }} style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12, background: 'var(--panel-2)' }}>
      <span style={{ fontSize: 14 }}>Who won it?</span>
      <Row>{a.bidders.map((id) => <button type="button" key={id} className="btn" aria-pressed={buyer === id} onClick={() => { setTo(id); setErr(''); }}
        style={{ minHeight: 32, background: buyer === id ? 'var(--accent)' : undefined, color: buyer === id ? 'var(--bg)' : undefined }}>{id === me ? 'Me' : name(id)} <span style={{ opacity: 0.7, fontSize: 12 }}>(max ${a.maxBid(id)})</span></button>)}</Row>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: 13 }}>For</span>
        <input className="input" inputMode="numeric" placeholder={!m.blind && a.top && buyer === a.top[0] ? `$${a.top[1]}` : '$'} value={price} onChange={(e) => { setPrice(e.target.value); setErr(''); }} style={{ width: 100, textAlign: 'center' }} />
        <button className="btn btn-primary" disabled={!buyer}>{buyer ? `Sold to ${buyer === me ? 'me' : name(buyer)}` : 'Sold'}</button>
      </div>
    </form>);

  // Blind: everyone still bidding locks one sealed bid; the host reveals; highest wins and pays their bid.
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

  const input = (v: string, on: (v: string) => void, ph: string) =>
    <input className="input" inputMode="numeric" placeholder={ph} value={v} onChange={(e) => { on(e.target.value); setErr(''); }} style={{ width: 120, textAlign: 'center' }} />;

  return (<>
    <Big>{m.cat}</Big>
    <span className="muted">${BUDGET} each · {SLOTS} items · {m.blind ? 'Blind auction' : 'Live auction'}{amMod ? ' · You’re the moderator — you put items up and don’t bid' : full ? ' · Your list is full' : ` · You have $${a.left(me)} and ${a.count(me)}/${SLOTS}`}{mod && !amMod ? ` · ${name(mod)} is moderating` : ''}</span>
    {amHost && !a.done && cur == null && (
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
        <input type="checkbox" checked={!!m.blind} onChange={(e) => setM({ blind: e.target.checked })} />
        Blind auction <span className="muted">(everyone bids once in secret, highest wins)</span>
      </label>)}

    {/* Before anything is sold, the moderator picks what everyone is building. */}
    {amHost && cur == null && !Object.keys(a.won).length && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', padding: 12, borderRadius: 12, background: 'var(--panel-2)', width: '100%' }}>
        <span style={{ fontSize: 14 }}>What are they building?</span>
        <Row>{C.DRAFT_POOLS.map((p) => <button key={p.cat} className="btn" aria-pressed={m.cat === p.cat} style={{ minHeight: 30, fontSize: 13, background: m.cat === p.cat ? 'var(--accent)' : undefined, color: m.cat === p.cat ? 'var(--bg)' : undefined }}
          onClick={() => { setCustom(null); setM({ cat: p.cat, pool: C.shuffle(p.items).slice(0, SLOTS * who.length + 3) }); }}>{p.cat}</button>)}
          <button className="btn" style={{ minHeight: 30, fontSize: 13 }} onClick={() => setCustom(custom ? null : { cat: 'Build a ', items: '' })}>Your own…</button></Row>
        {custom && (
          <form onSubmit={(e) => { e.preventDefault(); const items = custom.items.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
            if (!custom.cat.trim() || items.length < SLOTS) { setErr(`Give it a name and at least ${SLOTS} items, separated by commas`); return; }
            setErr(''); setM({ cat: custom.cat.trim(), pool: C.shuffle(items) }); setCustom(null); }}
            style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center', width: '100%', maxWidth: 520 }}>
            <input className="input" placeholder="Build a…" value={custom.cat} onChange={(e) => setCustom({ ...custom, cat: e.target.value })} style={{ width: '100%' }} />
            <button type="button" className="btn" disabled={busy} onClick={gen}>{busy ? 'Generating…' : custom.items.trim() ? '✨ Generate again' : '✨ Generate items'}</button>
            <textarea className="input" placeholder="Items, separated by commas — generate them or type your own, then edit" value={custom.items} onChange={(e) => setCustom({ ...custom, items: e.target.value })} rows={4} style={{ width: '100%' }} />
            <button className="btn btn-primary">Use this</button>
          </form>)}
        {err && cur == null && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      </div>)}

    {a.last && cur == null && <Good>{name(a.last.by)} got {a.last.item} for ${a.last.price}{a.last.bids ? ` · bids: ${Object.entries(a.last.bids).map(([id, v]) => `${name(id)} $${v}`).join(', ')}` : ''}</Good>}

    {/* Picking the next item: only the host sees what's left in the pool. */}
    {!a.done && cur == null && (amHost
      ? <><span>Pick the next item to auction <span className="muted">(only you can see this list)</span></span>
          <Row>{(m.pool as string[]).map((it, i) => !a.won[String(i)] && <button key={i} className="btn" onClick={() => putUp(i)}>{it}</button>)}</Row></>
      : <span className="muted">{host ? name(host) : 'The host'} is picking the next item…</span>)}

    {!a.done && cur != null && (<>
      <Secret>{item}</Secret>
      {!m.blind ? (<>
        <span>{a.top ? `${name(a.top[0])} leads at $${a.top[1]}` : 'Bid out loud or type a bid'}</span>
        {Object.keys(a.live).length > 0 && <span className="muted" style={{ fontSize: 13 }}>{Object.entries(a.live).sort((x, y) => y[1] - x[1]).map(([id, v]) => `${name(id)} $${v}`).join(' · ')}</span>}
        {SellBox}
        {!full && (<>
          <form onSubmit={(e) => { e.preventDefault(); const n = check(amt, (a.top?.[1] ?? 0) + 1); if (n !== null) { set({ [`bid.${cur}.${me}`]: n }); setAmt(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            {input(amt, setAmt, `$ up to ${max}`)}<button className="btn">Bid</button>
          </form>
        </>)}
      </>) : (<>
        {tie && tie.item === item && <span style={{ color: 'var(--warn)' }}>Tie at ${tie.price} between {tie.ids.map(name).join(' and ')} — bid again</span>}
        {!full && (a.sealed[me] !== undefined
          ? <span className="muted">Your sealed bid: <strong style={{ color: 'var(--text)' }}>${a.sealed[me]}</strong></span>
          : <form onSubmit={(e) => { e.preventDefault(); const n = check(amt); if (n !== null) { set({ [`sb.${cur}.${me}`]: n }); setAmt(''); } }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              {input(amt, setAmt, `$ up to ${max}`)}<button className="btn btn-primary">Lock bid</button>
            </form>)}
        <span className="muted" style={{ fontSize: 13 }}>{a.bidders.map((id) => `${name(id)} ${a.sealed[id] !== undefined ? '✓' : '…'}`).join(' · ')}</span>
        {amHost && <button className="btn btn-primary" disabled={!allSealed && sealedIn === 0} onClick={revealBlind}>{allSealed ? 'Reveal bids' : `Reveal now (${sealedIn}/${a.bidders.length} in)`}</button>}
        {seller && <span className="muted" style={{ fontSize: 13 }}>Or decide it yourself:</span>}
        {SellBox}
      </>)}
      {err && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      {amHost && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ cur: null, tie: null })}>Put it back</button>}
    </>)}

    {/* Running list of what everyone has. */}
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${bidPeople.length}, minmax(0,1fr))`, gap: 12, width: '100%' }}>
      {bidPeople.map((p) => { const mine = a.items(p.identity); return (
        <div key={p.identity} className="panel" style={{ padding: 10, background: 'var(--panel-2)', textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{p.identity === me ? 'You' : p.name}</strong><span className="muted">${a.left(p.identity)} left · {mine.length}/{SLOTS}</span></div>
          {Array.from({ length: SLOTS }, (_, k) => { const w = mine[k]; return (
            <div key={k} style={{ fontSize: 14, display: 'flex', justifyContent: 'space-between', gap: 6, opacity: w ? 1 : 0.4 }}>
              <span>{k + 1}. {w ? w.item : '—'}</span>
              {w && <span>${w.price}{amHost && <button className="btn btn-ghost" title="Undo this sale" aria-label="Undo this sale" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={() => set({ [`won.${w.i}`]: null, last: null })}>×</button>}</span>}
            </div>); })}
        </div>); })}
    </div>
  </>);
}

/* ---------------- $15 (G28) ---------------- */

/** With 3+ people whoever pressed Play moderates (picks the goal, can pick for whoever's turn it is, undo); the others
 *  play. With two players the table is shared, so a picked item is gone for the other. Keys under g.<round>.:
 *  pick.<cat>.<item> = who took it, t = turn counter, vote.<id>. */
const f15Mod = (m: M, who: string[]): string | null => (m.host && who.length >= 3 && who.includes(m.host) ? m.host : null);
function f15State(s: SharedStore, P: string, m: M, who: string[]) {
  const mod = f15Mod(m, who); const players = who.filter((id) => id !== mod);
  const g = m.g15 as Goal15;
  const picks = s.under<string>(P + 'pick.');
  const takenBy = (ci: number, ii: number) => picks[`${ci}.${ii}`] ?? null;
  const build = (id: string) => g.cats.map((_, ci) => { const ii = g.cats[ci].items.findIndex((_, k) => takenBy(ci, k) === id); return ii < 0 ? null : ii; });
  const spent = (id: string) => build(id).reduce<number>((a, ii) => a + (ii === null ? 0 : ii + 1), 0);
  const full = (id: string) => build(id).every((ii) => ii !== null);
  /** Can `id` take item ii in category ci and still finish every other category within $15? */
  const canPick = (id: string, ci: number, ii: number) => {
    if (takenBy(ci, ii) || build(id)[ci] !== null) return false;
    const rest = g.cats.reduce((a, c, k) => a + (k === ci || build(id)[k] !== null ? 0 : cheapest(c, (it) => !!takenBy(k, c.items.indexOf(it)))), 0);
    return spent(id) + ii + 1 + rest <= BUDGET15;
  };
  const anyPick = (id: string) => g.cats.some((c, ci) => c.items.some((_, ii) => canPick(id, ci, ii)));
  // One category at a time: everyone picks from it before the next one is shown. Who goes first rotates per category.
  const open = players.filter((id) => !full(id));
  const done = players.length > 0 && !open.length;
  const cat = done ? g.cats.length : g.cats.findIndex((_, ci) => players.some((id) => build(id)[ci] === null));
  const t = s.get<number>(P + `skip.${cat}`) ?? 0;
  const rot = players.length ? [...players.slice(cat % players.length), ...players.slice(0, cat % players.length)] : [];
  const waiting = rot.filter((id) => build(id)[cat] === null);
  const turn = !done && waiting.length ? waiting[t % waiting.length] : null;
  const anyInCat = (id: string) => g.cats[cat]?.items.some((_, ii) => canPick(id, cat, ii)) ?? false;
  return { mod, players, g, takenBy, build, spent, full, canPick, anyPick, anyInCat, cat, t, turn, done };
}

function Fifteen({ store, P, m, me, people, name, setM, again }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; setM: (patch: M) => void; again: () => void;
}) {
  const who = people.map((p) => p.identity);
  const f = f15State(store, P, m, who);
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const amMod = f.mod === me; const isHost = m.host === me || !who.includes(m.host);
  const runs = amMod || (!f.mod && isHost); // who can change the goal and undo
  const you = (id: string) => (id === me ? 'You' : name(id));
  const nothingPicked = f.players.every((id) => f.build(id).every((ii) => ii === null));
  const myTurn = f.turn === me;
  // Over budget can only happen if the other player took the cheap options: then only the cheapest item left is allowed.
  const stuck = f.turn ? !f.anyInCat(f.turn) : false;
  const seeAll = amMod || f.done; // players see one category at a time; the moderator sees the whole table
  const pick = (ci: number, ii: number) => {
    if (!f.turn || ci !== f.cat || f.takenBy(ci, ii) || f.build(f.turn)[ci] !== null) return;
    const c = f.g.cats[ci];
    if (stuck ? cheapest(c, (x) => !!f.takenBy(ci, c.items.indexOf(x))) !== ii + 1 : !f.canPick(f.turn, ci, ii)) return;
    set({ [`pick.${ci}.${ii}`]: f.turn });
  };
  const votes = store.under<string>(P + 'vote.');
  const tally: Record<string, number> = {}; for (const v of Object.values(votes)) tally[v] = (tally[v] ?? 0) + 1;
  // Build your own goal: type it, generate 5 categories × 5 options ($1–$5), edit anything, then use it.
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
    if (!own.goal.trim() || cats.length < 3) { setErr('Give it a goal and at least 3 full categories (a name and all 5 options)'); return; }
    setM({ g15: { goal: own.goal.trim().replace(/^\$?15\s*(to\s+)?/i, '').replace(/^./, (ch) => ch.toUpperCase()), cats } }); setOwn(null); setErr('');
  };
  const editCat = (ci: number, patch: Partial<Category15>) => setOwn((o) => o && { ...o, cats: o.cats.map((c, k) => (k === ci ? { ...c, ...patch } : c)) });

  return (<>
    <Big>${BUDGET15} to {f.g.goal.charAt(0).toLowerCase() + f.g.goal.slice(1)}</Big>
    <span className="muted">One item from each of {f.g.cats.length} categories, one category at a time · items cost $1–$5 · stay within ${BUDGET15}{f.players.length > 1 ? ' · once it’s picked, it’s gone' : ''}{f.mod ? (amMod ? ' · You’re moderating' : ` · ${name(f.mod)} is moderating`) : ''}</span>
    {runs && nothingPicked && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 14 }}>Pick the goal</span>
        <Row>{GOALS15.map((g) => <button key={g.goal} className="btn" aria-pressed={f.g.goal === g.goal} style={{ minHeight: 30, fontSize: 13, background: f.g.goal === g.goal ? 'var(--accent)' : undefined, color: f.g.goal === g.goal ? 'var(--bg)' : undefined }} onClick={() => { setOwn(null); setM({ g15: g }); }}>{g.goal}</button>)}
          <button className="btn" style={{ minHeight: 30, fontSize: 13 }} onClick={() => { setErr(''); setOwn(own ? null : blank()); }}>Your own…</button></Row>
        {own && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center', width: '100%', padding: 12, borderRadius: 12, background: 'var(--panel-2)' }}>
            <div style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 620 }}>
              <span style={{ alignSelf: 'center', fontWeight: 700 }}>$15 to</span>
              <input className="input" placeholder="e.g. survive a family reunion" value={own.goal} onChange={(e) => setOwn({ ...own, goal: e.target.value })} style={{ flex: 1 }} />
              <button type="button" className="btn" disabled={busy} onClick={gen}>{busy ? 'Generating…' : own.cats.some((c) => c.name) ? '✨ Generate again' : '✨ Generate'}</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6, width: '100%' }}>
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
            <button className="btn btn-primary" onClick={useOwn}>Use this</button>
          </div>)}
        {err && <span style={{ color: 'var(--rec)', fontSize: 13 }}>{err}</span>}
      </div>)}
    {!f.done && f.players.includes(me) && (
      <div style={{ display: 'flex', gap: 24, alignItems: 'baseline', justifyContent: 'center' }}>
        <span style={{ fontFamily: 'var(--font-head)', fontSize: 22, fontWeight: 700 }}>Category {f.cat + 1} of {f.g.cats.length}: {f.g.cats[f.cat].name}</span>
        <span style={{ fontFamily: 'var(--font-head)', fontSize: 22, fontWeight: 700, color: BUDGET15 - f.spent(me) < 0 ? 'var(--rec)' : 'var(--good)' }}>Your budget: ${BUDGET15 - f.spent(me)}</span>
      </div>)}
    {!f.done && f.turn && <span style={{ fontWeight: 600 }}>{myTurn ? 'Your pick' : `${name(f.turn)}’s pick`}{amMod ? ` — ${f.g.cats[f.cat].name}, tap what they say · $${BUDGET15 - f.spent(f.turn)} left` : ''}{stuck ? ' · nothing fits $15 anymore, cheapest item only' : ''}</span>}
    <div style={{ display: 'grid', gridTemplateColumns: seeAll ? `repeat(${f.g.cats.length}, minmax(0, 1fr))` : 'minmax(0, 360px)', justifyContent: 'center', gap: 8, width: '100%' }}>
      {f.g.cats.map((c, ci) => (seeAll || ci === f.cat) && (
        <div key={ci} style={{ display: 'flex', flexDirection: 'column', gap: 6, opacity: amMod && !f.done && ci !== f.cat ? 0.5 : 1 }}>
          <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, color: 'var(--accent-text)' }}>{c.name.toUpperCase()}{amMod && !f.done && ci === f.cat ? ' · NOW' : ''}</span>
          {c.items.map((it, ii) => {
            const by = f.takenBy(ci, ii);
            const can = !f.done && !!f.turn && ci === f.cat && (myTurn || amMod) && !by && f.build(f.turn)[ci] === null && (stuck ? cheapest(c, (x) => !!f.takenBy(ci, c.items.indexOf(x))) === ii + 1 : f.canPick(f.turn, ci, ii));
            return (
              <button key={ii} className="btn" disabled={!can} onClick={() => pick(ci, ii)} title={by ? `Picked by ${name(by)}` : undefined}
                style={{ minHeight: 44, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 13, textAlign: 'left', padding: '4px 10px',
                  opacity: by ? 0.45 : can || f.done ? 1 : 0.7, textDecoration: by && f.players.length > 1 ? 'line-through' : undefined }}>
                <span>{it}{by && <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)', textDecoration: 'none' }}>{you(by)}</span>}</span>
                <strong style={{ color: 'var(--good)' }}>${ii + 1}</strong>
              </button>); })}
        </div>))}
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${f.players.length}, minmax(0,1fr))`, gap: 12, width: '100%' }}>
      {f.players.map((id) => { const b = f.build(id); return (
        <div key={id} className="panel" style={{ padding: 10, background: 'var(--panel-2)', textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><strong>{you(id)}</strong><span className="muted" style={{ color: f.spent(id) > BUDGET15 ? 'var(--rec)' : undefined }}>${f.spent(id)} of ${BUDGET15}</span></div>
          {f.g.cats.map((c, ci) => { const ii = b[ci]; if (!seeAll && ci > f.cat) return null; return (
            <div key={ci} style={{ fontSize: 14, display: 'flex', justifyContent: 'space-between', gap: 6, opacity: ii === null ? 0.4 : 1 }}>
              <span><span className="muted">{c.name}:</span> {ii === null ? '—' : c.items[ii]}</span>
              {ii !== null && <span>${ii + 1}{runs && <button className="btn btn-ghost" title="Undo this pick" aria-label="Undo this pick" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={() => set({ [`pick.${ci}.${ii}`]: null })}>×</button>}</span>}
            </div>); })}
        </div>); })}
    </div>
    {runs && !f.done && f.turn && f.players.length > 1 && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ [`skip.${f.cat}`]: f.t + 1 })}>Skip turn</button>}
    {f.done && (<>
      {f.players.length > 1 ? (<>
        <span>Who pulled it off?</span>
        <Vote people={people.filter((p) => f.players.includes(p.identity))} mine={votes[me]} onVote={(id) => set({ [`vote.${me}`]: id })} />
        <span className="muted" style={{ fontSize: 13 }}>{Object.keys(tally).length ? f.players.map((id) => `${you(id)} ${tally[id] ?? 0}`).join(' · ') : 'Everyone votes, the moderator can also pick the winner below'}</span>
      </>) : <Good>Done — ${f.spent(f.players[0])} spent. Did it work?</Good>}
      {runs && <button className="btn btn-primary" onClick={again}>New goal</button>}
    </>)}
  </>);
}
function f15Winners(s: SharedStore, P: string, m: M, who: string[]): string[] | null {
  const f = f15State(s, P, m, who); if (!f.done || f.players.length < 2) return null;
  const t: Record<string, number> = {}; for (const v of Object.values(s.under<string>(P + 'vote.'))) t[v] = (t[v] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(t)); const lead = Object.keys(t).filter((id) => t[id] === top);
  return top > 0 && lead.length === 1 && Object.keys(s.under(P + 'vote.')).length >= who.length ? lead : null;
}

/* ---------------- Fast Money, moderated (G27) ---------------- */

/** The moderator is whoever pressed Play; everyone else plays, one after another. Keys under g.<round>.:
 *  q.<id> = question the player is on, a.<id>.<qi> = answer the moderator entered ('' = no answer),
 *  pts.<qi>.<id> = points the moderator changed, end.<id> = that player's clock, shown = result rows revealed. */
const fmmPlayers = (m: M): string[] => ((m.order ?? []) as string[]).filter((id) => id !== m.host);
const FMM_SECS = [20, 25, 25];
const fmmAnswer = (s: SharedStore, P: string, id: string, qi: number) => s.get<string | null>(`${P}a.${id}.${qi}`) ?? null;
/** Rare Air (G29): an answer has to be on the survey board, and the fewer people said it the more it's worth —
 *  the most common answer scores 10, the rarest one on the board 100. Off the board scores 0 (the moderator can change it). */
export function rarePoints(guess: string | null | undefined, sv: Survey): number {
  const i = matchAnswer(guess, sv); if (i < 0) return 0;
  const ns = sv.answers.map((x) => x.n); const hi = Math.max(...ns), lo = Math.min(...ns);
  return hi === lo ? 100 : Math.round(10 + (90 * (hi - sv.answers[i].n)) / (hi - lo));
}
const pointsFor = (rare: boolean, guess: string | null | undefined, sv: Survey) => (rare ? rarePoints(guess, sv) : autoPoints(guess, sv));
const fmmPoints = (s: SharedStore, P: string, sv: Survey, qi: number, id: string, rare = false) =>
  s.get<number>(`${P}pts.${qi}.${id}`) ?? pointsFor(rare, fmmAnswer(s, P, id, qi), sv);
const RARE_TARGET = 300;

/** Results board (same look as G3): the moderator reveals it one question at a time. */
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
  return { cols: pl.map(name), rows, totals, done: pl.length > 0 && shown >= qs.length };
}
/** One player needs 200 to win (300 in Rare Air); with two, the higher total wins. */
export function fmmWinners(t: FmTable, pl: string[], rare = false): string[] | null {
  if (!t.done || !pl.length) return null;
  if (pl.length === 1) return t.totals[0] >= (rare ? RARE_TARGET : 200) ? [pl[0]] : [];
  const top = Math.max(...t.totals); return top > 0 ? pl.filter((_, j) => t.totals[j] === top) : [];
}

function ModFastMoney({ store, P, m, me, people, name, setM, again }: {
  store: SharedStore; P: string; m: M; me: string; people: Person[]; name: (id: string) => string; setM: (patch: M) => void; again: () => void;
}) {
  const [said, setSaid] = useState('');
  const [warn, setWarn] = useState('');
  const set = (kv: Record<string, unknown>) => store.setMany(Object.fromEntries(Object.entries(kv).map(([k, v]) => [P + k, v])));
  const who = people.map((p) => p.identity);
  const qs: Survey[] = m.qs; const pl = fmmPlayers(m);
  // The moderator runs everything; if they've dropped out, anyone can carry on.
  const amMod = m.host === me || !who.includes(m.host);
  const you = (id: string) => (id === me ? 'You' : name(id));
  const rare = !!m.rare; // Rare Air (G29): rarest answer on the board wins, repeats are fine

  if (m.phase === 'results') {
    const t = fmmTable(store, P, m, name); const shown = store.get<number>(P + 'shown') ?? 0;
    const w = fmmWinners(t, pl, rare); const sum = t.totals.reduce((a, b) => a + b, 0); const goal = rare ? RARE_TARGET : 200;
    return (<>
      <Big>{t.done ? 'Results' : shown ? 'Revealing the results…' : 'Time’s up — results coming'}</Big>
      <FmBoardView t={t} canEdit={amMod} onEdit={(i, j, v) => set({ [`pts.${i}.${pl[j]}`]: v })} rare={rare} />
      {amMod && !t.done && <Row>
        <button className="btn btn-primary" onClick={() => set({ shown: shown + 1 })}>Reveal question {shown + 1}</button>
        <button className="btn" onClick={() => set({ shown: qs.length })}>Reveal all</button>
      </Row>}
      {amMod && shown > 0 && <span className="muted" style={{ fontSize: 13 }}>Click any points box to change it.</span>}
      {t.done && (<>
        <Good>{pl.length === 1
          ? (t.totals[0] >= goal ? `${you(pl[0])} hit ${t.totals[0]} — over ${goal}, that’s a win!` : `${you(pl[0])} scored ${t.totals[0]} — ${goal - t.totals[0]} short of ${goal}`)
          : w?.length ? `${w.map(you).join(' & ')} win${w.length > 1 || w[0] === me ? '' : 's'} with ${Math.max(...t.totals)}` : 'Nobody scored'}</Good>
        {pl.length > 1 && !rare && <span className="muted">Combined: {sum} {sum >= 200 ? '(cleared 200!)' : `(${200 - sum} short of 200)`}</span>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, textAlign: 'left' }}>
          <span className="muted" style={{ fontSize: 12, letterSpacing: 1 }}>{rare ? 'RAREST ANSWERS ON THE BOARD' : 'TOP ANSWERS'}</span>
          {qs.map((sv, i) => <span key={i}><span className="muted">{i + 1}. {sv.q}:</span> {(rare ? [...sv.answers].reverse() : sv.answers).slice(0, 3).map((x) => `${x.a} ${x.n}`).join(' · ')}</span>)}
        </div>
        {amMod && <button className="btn btn-primary" onClick={again}>Play again</button>}
      </>)}
    </>);
  }

  // ---- play: one player at a time ----
  const turn: number = m.turn ?? 0; const cur = pl[turn];
  if (!cur) return <span className="muted">Fast Money needs a moderator and at least one player.</span>;
  const qi = store.get<number>(P + `q.${cur}`) ?? 0; const sv = qs[qi];
  const answered = (id: string, i: number) => fmmAnswer(store, P, id, i) !== null;
  const done = qs.every((_, i) => answered(cur, i));
  const endsAt = store.get<number>(P + `end.${cur}`) ?? undefined;
  const timeUp = !!endsAt && Date.now() >= endsAt;
  const secs = FMM_SECS[Math.min(turn, FMM_SECS.length - 1)];
  const isLast = turn >= pl.length - 1;
  /** Next unanswered question after `from` (wrapping round), or -1 when all are answered. */
  const nextOpen = (from: number, also?: number) => {
    for (let k = 1; k <= qs.length; k++) { const i = (from + k) % qs.length; if (i !== also && !answered(cur, i)) return i; }
    return -1;
  };
  const accept = (text: string) => {
    const v = text.trim(); setWarn('');
    if (v && !rare) { // a repeat of an earlier player's answer doesn't count: ask for another
      const hit = matchAnswer(v, sv);
      const dup = pl.slice(0, turn).find((id) => { const a = fmmAnswer(store, P, id, qi); return !!a && (norm(a) === norm(v) || (hit >= 0 && matchAnswer(a, sv) === hit)); });
      if (dup) { setWarn(`“${v}” was already said by ${name(dup)} — ask for another answer`); return; }
    }
    const nx = nextOpen(qi, qi);
    set({ [`a.${cur}.${qi}`]: v, [`q.${cur}`]: nx < 0 ? qi : nx }); setSaid('');
  };
  const pass = () => { const nx = nextOpen(qi); if (nx >= 0) set({ [`q.${cur}`]: nx }); setSaid(''); setWarn(''); };
  const finishTurn = () => { setSaid(''); setWarn(''); if (isLast) { setM({ phase: 'results' }); set({ shown: 0 }); } else setM({ turn: turn + 1 }); };
  const dots = <span style={{ letterSpacing: 4 }}>{qs.map((_, i) => (answered(cur, i) ? '●' : '○')).join('')}</span>;

  if (!amMod) {
    const mine = cur === me; const waiting = pl.indexOf(me) > turn;
    return (<>
      <span className="muted">{name(m.host)} is moderating · {pl.length > 1 ? `player ${turn + 1} of ${pl.length}` : 'one player'}</span>
      <Big>{mine ? 'Your turn — answer out loud!' : `${name(cur)} is answering`}</Big>
      {endsAt && !done ? <Timer endsAt={endsAt} /> : !done && <span className="muted">{secs} seconds once the clock starts</span>}
      {!done && <Secret>{qi + 1}. {sv.q}</Secret>}
      {dots}
      <span className="muted" style={{ fontSize: 13 }}>{rare ? 'Go obscure: the fewer people who gave your answer, the more it’s worth — but it has to be on the board. ' : ''}{waiting ? `You can’t hear ${name(cur)} right now — your turn is next. ` : ''}Answers stay hidden until the moderator reveals the results.</span>
    </>);
  }

  const prev = pl.slice(0, turn).map((id) => ({ id, a: fmmAnswer(store, P, id, qi) })).filter((x) => x.a);
  return (<>
    <span className="muted">You’re moderating · {you(cur)}{pl.length > 1 ? ` (player ${turn + 1} of ${pl.length})` : ''} is answering · {dots}</span>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
      {endsAt ? <Timer endsAt={endsAt} /> : <button className="btn btn-primary" onClick={() => set({ [`end.${cur}`]: Date.now() + secs * 1000 })}>Start the clock ({secs}s)</button>}
      {endsAt && <button className="btn btn-ghost" style={{ fontSize: 12, minHeight: 28 }} onClick={() => set({ [`end.${cur}`]: Date.now() + 15000 })}>+15s</button>}
    </div>
    {!done ? (<>
      <Secret>Read aloud: {qi + 1}. {sv.q}</Secret>
      {prev.length > 0 && <span style={{ color: 'var(--warn)', fontSize: 14 }}>Already said: {prev.map((x) => `${name(x.id)} “${x.a}”`).join(' · ')}</span>}
      <form onSubmit={(e) => { e.preventDefault(); if (said.trim()) accept(said); }} style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
        <input className="input" autoFocus placeholder={`What did ${name(cur)} say?`} value={said} onChange={(e) => { setSaid(e.target.value); setWarn(''); }} style={{ width: 260 }} />
        <button className="btn btn-primary">Accept</button>
      </form>
      {warn && <span style={{ color: 'var(--rec)', fontSize: 14 }}>{warn}</span>}
      <Row>
        <button className="btn" onClick={pass} disabled={nextOpen(qi) < 0}>Pass (come back to it)</button>
        <button className="btn" onClick={() => accept('')}>No answer</button>
      </Row>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: 12 }}>{rare ? 'Survey of 200 · rarest first, with points · only you see this · tap to accept' : 'Survey of 200 · only you see this · tap to accept'}</span>
        <Row>{(rare ? [...sv.answers].reverse() : sv.answers).map((x, i) => <button key={i} className="btn" style={{ minHeight: 30, fontSize: 13, opacity: 0.8 }} onClick={() => accept(x.a)}>{x.a} · {rare ? `${x.n} said · ${rarePoints(x.a, sv)} pts` : x.n}</button>)}</Row>
      </div>
    </>) : <Good>All 5 answered</Good>}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 14, minWidth: 280, textAlign: 'left' }}>
      {qs.map((q, i) => { const a = fmmAnswer(store, P, cur, i); return (
        <div key={i} onClick={() => !done && set({ [`q.${cur}`]: i })} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, cursor: done ? 'default' : 'pointer', fontWeight: i === qi && !done ? 700 : 400 }}>
          <span className="muted">{i + 1}. {q.q.length > 34 ? q.q.slice(0, 33) + '…' : q.q}</span>
          <span>{a === null ? '' : a ? `${a} · ${pointsFor(rare, a, q)}` : '—'}{a !== null && <button className="btn btn-ghost" title="Clear this answer" aria-label="Clear this answer" style={{ minHeight: 20, padding: '0 4px', fontSize: 12 }} onClick={(e) => { e.stopPropagation(); set({ [`a.${cur}.${i}`]: null, [`q.${cur}`]: i }); }}>×</button>}</span>
        </div>); })}
    </div>
    {(done || timeUp || endsAt) && <button className={done || timeUp ? 'btn btn-primary' : 'btn'} onClick={finishTurn}>{isLast ? 'Show the results' : `Next: ${name(pl[turn + 1])}`}</button>}
  </>);
}

/* ---------------- Fast Money (G3) ---------------- */

export type FmTable = {
  cols: string[];
  rows: { q: string | null; cells: { a: string | null; p: number | null }[] }[];
  totals: number[];
  done: boolean;
};

/** Board state for the reveal: answers come out one cell at a time (row by row), then points the same way. */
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

/** Who won a finished Fast Money: highest total among guessers; a lone guesser needs 200 (the show's rule). */
export function fmWinners(t: FmTable, guessers: string[]): string[] | null {
  if (!t.done || !guessers.length) return null;
  if (guessers.length === 1) return t.totals[0] >= 200 ? [guessers[0]] : [];
  const top = Math.max(...t.totals); return top > 0 ? guessers.filter((_, j) => t.totals[j] === top) : [];
}

function FmBoardView({ t, canEdit, onEdit, rare }: { t: FmTable; canEdit: boolean; onEdit: (row: number, col: number, v: number) => void; rare?: boolean }) {
  const [editing, setEditing] = useState<string | null>(null);
  const cell: React.CSSProperties = { background: '#000', color: '#fff', fontWeight: 800, minHeight: 46, display: 'flex', alignItems: 'center', padding: '4px 12px', fontSize: 20, lineHeight: 1.1, textAlign: 'left' };
  const cols = t.cols.map(() => 'minmax(0,1fr) 62px').join(' ');
  return (
    <div style={{ width: '100%', maxWidth: 820, padding: 14, borderRadius: 6, border: `3px solid ${rare ? '#2A0E3D' : '#0B1D4D'}`, background: rare ? 'radial-gradient(ellipse at center, #1FA58C 0%, #156B6E 50%, #2A0E3D 100%)' : 'radial-gradient(ellipse at center, #2E62D0 0%, #1B3F98 55%, #102A6E 100%)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 8 }}>
        {t.cols.map((c, j) => <span key={j} style={{ gridColumn: 'span 2', color: '#fff', fontWeight: 800, fontSize: 15, textAlign: 'left', letterSpacing: 0.5 }}>{c.toUpperCase()}</span>)}
      </div>
      {t.rows.map((r, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ color: '#C7D6FF', fontSize: 13, minHeight: 16, textAlign: 'left' }}>{r.q ? `${i + 1}. ${r.q}` : ''}</span>
          <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 8 }}>
            {r.cells.map((c, j) => {
              const key = `${i}.${j}`;
              return [
                <div key={key + 'a'} style={{ ...cell, fontSize: (c.a?.length ?? 0) > 16 ? 15 : 20 }}>{c.a ?? ''}</div>,
                <div key={key + 'p'} style={{ ...cell, justifyContent: 'center', padding: 0, cursor: canEdit && c.p !== null ? 'pointer' : 'default' }}
                  title={canEdit && c.p !== null ? 'Click to change the points' : undefined}
                  onClick={() => canEdit && c.p !== null && setEditing(key)}>
                  {editing === key
                    ? <input autoFocus type="number" min={0} max={200} defaultValue={c.p ?? 0} style={{ width: 54, background: '#000', color: '#fff', border: '1px solid #FF8A5B', fontWeight: 800, fontSize: 18, textAlign: 'center' }}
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
          <span key={j + 'l'} style={{ color: '#fff', fontWeight: 800, textAlign: 'right', alignSelf: 'center', paddingRight: 6 }}>TOTAL</span>,
          <div key={j + 'n'} style={{ ...cell, justifyContent: 'center', padding: 0, background: '#0B1D4D', border: '2px solid #fff' }}>{n}</div>,
        ])}
      </div>
    </div>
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
  // The asker runs the game; if they've dropped out, anyone can carry on.
  const drives = m.asker === me || !who.includes(m.asker);
  const N = qs.length * G.length;
  const fa = store.get<number>(P + 'fa') ?? 0; const fp = store.get<number>(P + 'fp') ?? 0;
  const next = (nx: string) => startGame(store, 'fast-money', people, { asker: nx, guessers: who.filter((w) => w !== nx) });

  if (m.phase === 'ask') {
    const locked = G.filter((id) => store.get(`${P}guess.${m.i}.${id}`) != null);
    return (<>
      <span className="muted" style={{ fontSize: 13 }}>{m.i + 1} / {qs.length}</span>
      {m.asker === me
        ? <Secret>{sv.q}</Secret>
        : G.includes(me) ? <><Big>Read the lips</Big>{answer(`guess.${m.i}`, 'Type your answer')}</> : <Big>{name(m.asker)} is asking</Big>}
      <Row>{G.map((id) => <span key={id} title={name(id)} style={{ fontSize: 13, color: locked.includes(id) ? 'var(--good)' : 'var(--muted)' }}>{locked.includes(id) ? '●' : '○'} {name(id)}</span>)}</Row>
      {drives && (m.i + 1 < qs.length
        ? <button className="btn btn-primary" onClick={() => setM({ i: m.i + 1 })}>Next question</button>
        : <button className="btn btn-primary" onClick={() => { setM({ phase: 'reveal' }); set({ fa: 0, fp: 0 }); }}>Reveal</button>)}
    </>);
  }

  const t = fmTable(store, P, m, name);
  return (<>
    <FmBoardView t={t} canEdit={drives} onEdit={(i, j, v) => set({ [`pts.${i}.${G[j]}`]: v })} />
    {drives
      ? (fa < N ? <button className="btn btn-primary" onClick={() => set({ fa: fa + 1 })}>Next answer</button>
        : fp < N ? <button className="btn btn-primary" onClick={() => set({ fp: fp + 1 })}>Next points</button>
        : null)
      : !t.done && <span className="muted">{name(m.asker)} is revealing</span>}
    {t.done && <Good>{G.length === 1
      ? (t.totals[0] >= 200 ? `${t.cols[0]} hit 200 with ${t.totals[0]}!` : `${t.cols[0]} scored ${t.totals[0]} — ${200 - t.totals[0]} short of 200`)
      : (() => { const w = fmWinners(t, G) ?? []; return !w.length ? 'Nobody scored' : w.length > 1 ? `Tie at ${Math.max(...t.totals)}` : `${name(w[0])} wins with ${Math.max(...t.totals)}`; })()}</Good>}
    {drives && (
      <details style={{ fontSize: 13, textAlign: 'left', maxWidth: 820, width: '100%' }}>
        <summary className="muted" style={{ cursor: 'pointer' }}>Survey</summary>
        {qs.map((s, i) => <div key={i} style={{ marginTop: 6 }}><strong>{i + 1}. {s.q}</strong><div className="muted">{s.answers.map((a) => `${a.a} ${a.n}`).join(' · ')}</div></div>)}
      </details>)}
    {t.done && <Row>
      <button className="btn btn-primary" onClick={() => next(m.asker)}>Play again</button>
      {who.length > 1 && <button className="btn" onClick={() => next(who[(who.indexOf(m.asker) + 1) % who.length])}>Next asker</button>}
    </Row>}
  </>);
}

/* ---------------- Scoreboard: one point per mini game won ---------------- */

type Wins = Record<string, string>; // identity → name, for one round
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
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
      {!compact && <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, color: 'var(--muted)' }}>SCORE</span>}
      {list.map((x) => (
        <span key={x.id} style={{ padding: compact ? '2px 10px' : '4px 12px', borderRadius: 999, fontWeight: 600, fontSize: compact ? 13 : 14, background: top > 0 && x.pts === top ? 'var(--accent)' : 'var(--panel-2)', color: top > 0 && x.pts === top ? 'var(--bg)' : undefined }}>
          {x.name} {x.pts}
        </span>))}
      {top > 0 && !compact && <button className="btn" style={{ background: 'transparent', color: 'var(--muted)', fontSize: 12, minHeight: 28 }} onClick={reset}>Reset</button>}
    </div>);
}

/** Who won this round. Filled in automatically when the game has a clear winner; anyone can change it. */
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
      {names.length ? <span style={{ fontWeight: 600 }}>🏆 {names.join(' & ')} +1</span> : null}
      <button className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => setOpen(true)}>{names.length ? 'Change' : '+1 winner'}</button>
    </div>);
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', fontSize: 13 }}>
      {people.map((p) => { const on = !!cur?.[p.identity]; return (
        <button key={p.identity} className="btn" aria-pressed={on} style={{ minHeight: 28, fontSize: 13, background: on ? 'var(--accent)' : undefined, color: on ? 'var(--bg)' : undefined }} onClick={() => toggle(p)}>{p.isLocal ? 'Me' : p.name}</button>); })}
      <button className="btn btn-ghost" style={{ minHeight: 28, fontSize: 12 }} onClick={() => setOpen(false)}>Done</button>
    </div>);
}

export const imageUrl = (q: string) => `/api/image?q=${encodeURIComponent(q)}`;
/** Guess the Price photo; hides itself if no image comes back. */
function ItemPhoto({ q }: { q: string }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return <img src={imageUrl(q)} alt="" onError={() => setOk(false)} style={{ maxWidth: 'min(420px, 90%)', maxHeight: 260, objectFit: 'contain', borderRadius: 12, background: '#fff', padding: 8 }} />; // eslint-disable-line @next/next/no-img-element
}
