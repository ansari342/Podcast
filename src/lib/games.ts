/**
 * Game catalog (brief: Games spec). Each game declares a minimum player count and rules per count (G14, G15),
 * the one-line text shown in the Games tab, and whether the board is in the active video by default (V4).
 */
export type GameId =
  | 'imposter' | 'imposter-question' | 'tier-list' | 'fast-money' | 'blind-ranking' | 'auction-draft' | 'snake-draft'
  | 'most-likely-to' | 'red-green-flag' | 'higher-lower' | 'trivia' | 'thermostat' | 'thermostat-questions'
  | 'name-3-in-5' | 'guess-the-sound' | 'tell-me-without' | 'guess-the-price' | 'family-feud' | 'fifth-grader' | 'fast-money-mod' | 'fifteen' | 'rare-air' | 'guess-who-what';

export type Game = {
  id: GameId; code: string; name: string; line: string; min: 1 | 2 | 3; boardOnRecording: boolean;
  rules: Partial<Record<1 | 2 | 3, string>>;
  /** Special media routing the game needs from the call layer. */
  routing?: 'mute-asker-for-guessers' | 'hide-video-from-guessers';
};

export const GAMES: Game[] = [
  { id: 'imposter', code: 'G1', name: 'Imposter', line: 'Find who doesn’t know the word.', min: 3, boardOnRecording: false,
    rules: { 3: 'Two get the secret word; the imposter gets only the category and one hint word to start from. One-word clues for 3 rounds, then vote.' } },
  { id: 'imposter-question', code: 'G16', name: 'Imposter question', line: 'Spot who got a different question.', min: 3, boardOnRecording: true,
    rules: { 3: 'Everyone answers a question privately; the imposter got a different one. Reveal your answers one by one out loud, then one player reads the real question, then vote.' } },
  { id: 'tier-list', code: 'G2', name: 'Tier list', line: 'Rank anything from S to F.', min: 1, boardOnRecording: true,
    rules: { 1: 'Rank solo and explain your picks.', 2: 'Build one list together; argue every placement.', 3: 'One shared list; majority breaks ties.' } },
  { id: 'fast-money', code: 'G3', name: 'Fast Money, no sound', line: 'Read the asker’s lips.', min: 2, boardOnRecording: true, routing: 'mute-asker-for-guessers',
    rules: { 2: 'One person asks all 5 questions; the other can’t hear, reads lips and types an answer. Answers, then points, are revealed at the end.', 3: 'One person asks all 5 questions; the other two can’t hear, read lips and type answers. Answers, then points, are revealed at the end — most points wins.' } },
  { id: 'fast-money-mod', code: 'G27', name: 'Fast Money', line: 'Five survey questions against the clock.', min: 2, boardOnRecording: true,
    rules: { 2: 'Whoever presses Play moderates: they read 5 survey questions and type (or tap) what the player says. 20 seconds, pass to come back to one. Answers stay hidden until the moderator reveals the results — 200 points wins.', 3: 'Whoever presses Play moderates: they read 5 survey questions and type (or tap) each answer said out loud. Player 1 gets 20 seconds; player 2 can’t hear player 1 and gets 25 seconds, and a repeat answer means try again. The moderator reveals the results question by question — most points wins.' } },
  { id: 'rare-air', code: 'G29', name: 'Rare Air', line: 'Five survey questions — the rarest answer wins.', min: 2, boardOnRecording: true,
    rules: { 2: 'Like Fast Money, but backwards: whoever presses Play moderates, reads 5 survey questions and types (or taps) what the player says. An answer has to be on the survey board, and the fewer people gave it, the more it scores (most common 10, rarest 100). Off the board scores 0. Hit 300 to win.', 3: 'Like Fast Money, but backwards: whoever presses Play moderates and types (or taps) each answer said out loud. An answer has to be on the survey board, and the fewer people gave it, the more it scores (most common 10, rarest 100); off the board scores 0. Player 2 can’t hear player 1. The moderator reveals the results — most points wins.' } },
  { id: 'fifteen', code: 'G28', name: '$15', line: 'Fifteen bucks to pull it off. Spend wisely.', min: 1, boardOnRecording: true,
    rules: { 1: 'Pick one item from each category ($1–$5 each) to pull off the goal without going over $15.', 2: 'Take turns picking one item from each category ($1–$5 each) without going over $15. The table is shared: once one of you picks an item, it’s gone. Vote on who pulled it off.', 3: 'Whoever presses Play moderates: they pick the goal and can tap picks said out loud. The other two take turns picking one item from each category ($1–$5 each) within $15; once an item is picked it’s gone. Vote on who pulled it off.' } },
  { id: 'blind-ranking', code: 'G4', name: 'Blind ranking', line: 'Tier it S to F without seeing what’s next.', min: 1, boardOnRecording: true,
    rules: { 1: 'Items come one at a time: drop each into a tier (S to F) before you see the next. No moving them later.', 2: 'Items come one at a time; each of you drops it into a tier (S to F) without seeing what’s next. Compare your tier lists at the end.', 3: 'Items come one at a time; everyone drops it into a tier (S to F) without seeing what’s next. Three tier lists compared at the end.' } },
  { id: 'auction-draft', code: 'G17', name: 'Auction draft', line: '$20 each. Bid your way to the best build.', min: 2, boardOnRecording: true,
    rules: { 2: 'The host picks what you’re building (a prison cell, an outfit… or your own) and puts items up one at a time. Each has $20 for 5 items. Bid out loud; the host taps who won and for how much. Blind (host toggle): everyone locks one secret bid, highest wins. Vote picks the best build.', 3: 'Whoever presses Play moderates and doesn’t bid: they pick what you’re building (a prison cell, an outfit… or their own), put items up one at a time, and decide who won each one and for how much. The other two have $20 each for 5 items. Blind: one secret bid each, the moderator reveals. Vote picks the best build.' } },
  { id: 'family-feud', code: 'G25', name: 'Family Feud', line: 'Guess the top answers on the survey board.', min: 2, boardOnRecording: true,
    rules: { 2: 'Take turns guessing what the survey said — type it or say it. A hit flips that answer and scores its points; a miss is a strike, three strikes and you’re out. Most points wins.', 3: 'Whoever presses Play hosts: they read the question, see the board, and flip answers said out loud (or tap ✗). The other two take turns guessing — typed guesses flip automatically. Three strikes and you’re out. Most points wins.' } },
  { id: 'fifth-grader', code: 'G26', name: 'Are You Smarter Than a 5th Grader?', line: '1st to 5th grade questions. Don’t get schooled.', min: 1, boardOnRecording: true,
    rules: { 1: 'Pick a question from the board and answer it — 1st grade is worth 1 point, 5th grade 5.', 2: 'Take turns picking from the board; everyone answers in secret, then reveal. Points = grade. One Peek and one Copy each.', 3: 'Take turns picking from the board; everyone answers in secret, then reveal. Points = grade. Each player gets one Peek (see someone’s locked answer) and one Copy (lock in theirs). Most points wins.' } },
  { id: 'snake-draft', code: 'G5', name: 'Snake draft', line: 'Take turns picking the best list.', min: 2, boardOnRecording: true,
    rules: { 2: '1v1 snake draft (1-2, 2-1, …).', 3: 'Three-team snake draft (1-2-3, 3-2-1, …).' } },
  { id: 'most-likely-to', code: 'G6', name: 'Most Likely To', line: 'Point at who fits.', min: 3, boardOnRecording: false,
    rules: { 3: 'Everyone points at who fits the prompt.' } },
  { id: 'red-green-flag', code: 'G6b', name: 'Red Flag or Green Flag', line: 'Vote red or green.', min: 1, boardOnRecording: false,
    rules: { 1: 'Give your verdict.', 2: 'A split vote means a 30-second debate.', 3: 'Majority wins; the odd one out defends.' } },
  { id: 'higher-lower', code: 'G7', name: 'Higher or Lower', line: 'Guess higher or lower.', min: 1, boardOnRecording: true,
    rules: { 1: 'Keep a streak.', 2: 'Take turns, best streak wins.', 3: 'Take turns, best streak wins.' } },
  { id: 'trivia', code: 'G18', name: 'Trivia', line: 'Guess the answer, reveal when ready.', min: 1, boardOnRecording: true,
    rules: { 1: 'Guess, then reveal.', 2: 'Closest guess wins.', 3: 'Closest guess wins.' } },
  { id: 'thermostat', code: 'G19', name: 'Thermostat', line: 'Show a secret number without words.', min: 2, boardOnRecording: true,
    rules: { 2: 'One shows a secret number with body language; the other guesses.', 3: 'One shows; the other two race to guess.' } },
  { id: 'thermostat-questions', code: 'G24', name: 'Thermostat: Questions', line: 'Ask questions to find their secret number.', min: 2, boardOnRecording: true,
    rules: { 2: 'One holds a secret number 1–10; the other asks questions, then guesses.', 3: 'One holds the number; the other two take turns asking and race to guess.' } },
  { id: 'name-3-in-5', code: 'G20', name: 'Name 3 in 5', line: 'Name three things in five seconds.', min: 1, boardOnRecording: true,
    rules: { 1: 'Beat the clock.', 2: 'Take turns; the other judges.', 3: 'Take turns; the others judge.' } },
  { id: 'guess-who-what', code: 'G30', name: 'Guess Who or What', line: 'Type a secret person or thing. They ask, you answer yes or no.', min: 2, boardOnRecording: true,
    rules: { 2: 'Each of you types a secret person or thing. Then take turns: the other asks yes or no questions out loud until they guess it, then reveal.', 3: 'Everyone types a secret person or thing. One at a time, the other two ask yes or no questions out loud to guess it, then reveal and move on.' } },
  { id: 'guess-the-sound', code: 'G21', name: 'Guess the Sound', line: 'Guess the sound in three seconds.', min: 2, boardOnRecording: true, routing: 'hide-video-from-guessers',
    rules: { 2: 'One makes a sound off camera; the other guesses in 3 s.', 3: 'One makes the sound; the other two race.' } },
  { id: 'tell-me-without', code: 'G22', name: 'Tell Me Without Telling Me', line: 'Describe a word under a twist rule.', min: 2, boardOnRecording: true,
    rules: { 2: 'Describe a secret word under a twist rule; the other guesses.', 3: 'Describe it; the other two race.' } },
  { id: 'guess-the-price', code: 'G23', name: 'Guess the Price', line: 'Closest without going over wins.', min: 1, boardOnRecording: true,
    rules: { 1: 'Try to get within 10%.', 2: 'Closest without going over wins.', 3: 'Closest without going over wins.' } },
];

export const clampCount = (n: number) => Math.min(3, Math.max(1, n)) as 1 | 2 | 3;
export const isPlayable = (g: Game, people: number) => people >= g.min;
export const rulesFor = (g: Game, people: number) => g.rules[clampCount(people)] ?? '';

/** Trivia questions (G18). Replace with packs from the database (G10). Answers must carry a source. */
export const TRIVIA: { q: string; a: string; source: string }[] = [
  { q: 'How many words are in the English language?', a: 'The Oxford English Dictionary lists over 600,000 word forms', source: 'Oxford English Dictionary' },
  { q: 'How many bones are in the adult human body?', a: '206', source: 'Standard anatomy' },
  { q: 'How many keys does a standard piano have?', a: '88', source: 'Standard piano' },
  { q: 'How many countries are members of the United Nations?', a: '193', source: 'United Nations' },
];
