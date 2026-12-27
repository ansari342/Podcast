/**
 * Game catalog (brief: Games spec). Each game declares a minimum player count and rules per count (G14, G15),
 * the one-line text shown in the Games tab, whether the board is in the active video by default (V4),
 * and its default stage layout ('spotlight' for camera/face-driven games, 'board' for table/grid games).
 */
export type GameId =
  | 'imposter' | 'imposter-question' | 'tier-list' | 'fast-money' | 'blind-ranking' | 'auction-draft' | 'snake-draft'
  | 'most-likely-to' | 'red-green-flag' | 'higher-lower' | 'trivia' | 'thermostat' | 'thermostat-questions'
  | 'name-3-in-5' | 'guess-the-sound' | 'tell-me-without' | 'guess-the-price' | 'family-feud' | 'fifth-grader' | 'fast-money-mod' | 'fifteen' | 'rare-air' | 'guess-who-what';

export type GameCategory = 'party' | 'draft' | 'gameshow' | 'quick';

export type Game = {
  id: GameId; code: string; name: string; line: string; min: 1 | 2 | 3; boardOnRecording: boolean;
  layout: 'board' | 'spotlight';
  category: GameCategory;
  rules: Partial<Record<1 | 2 | 3, string>>;
  /** Special media routing the game needs from the call layer. */
  routing?: 'mute-asker-for-guessers' | 'hide-video-from-guessers' | 'soundproof-waiting';
};

export const GAMES: Game[] = [
  { id: 'imposter', code: 'G1', name: 'Imposter', line: 'Find who doesn’t know the word.', min: 3, boardOnRecording: false, layout: 'spotlight', category: 'party',
    rules: { 3: 'Two get the secret word; the imposter gets only the category (plus an optional hint). Give one-word clues in turn order for 3 rounds, then vote.' } },
  { id: 'imposter-question', code: 'G16', name: 'Imposter question', line: 'Spot who got a different question.', min: 3, boardOnRecording: true, layout: 'board', category: 'party',
    rules: { 3: 'Everyone answers a question privately; the imposter gets a different one. Reveal answers one by one, the reader reads the real question aloud, then vote.' } },
  { id: 'fast-money-mod', code: 'G27', name: 'Fast Money', line: 'Five survey questions against the clock.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'One person moderates (you can swap before starting): read 5 survey questions and type or tap what the player says. 20 seconds, pass to come back. Hit 200 to win.', 3: 'One person moderates; the other two play one at a time. Player 2 is soundproofed (can’t hear Player 1 or the moderator, and questions stay hidden) until their turn. Repeat answers don’t count — most points wins.' } },
  { id: 'rare-air', code: 'G29', name: 'Rare Air', line: 'Five survey questions — the rarest answer wins.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'Like Fast Money, backwards: answer has to be on the survey board, and the fewer people gave it, the more it scores (most common 10, rarest 100). Off the board = 0. Hit 300 to win.', 3: 'Moderator runs 5 survey questions; rarest on-board answers score up to 100. Player 2 is soundproofed until their turn. Most points wins.' } },
  { id: 'fast-money', code: 'G3', name: 'Fast Money, no sound', line: 'Read the asker’s lips.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'gameshow', routing: 'mute-asker-for-guessers',
    rules: { 2: 'One person asks 5 survey questions while muted; the other reads lips and types answers. Reveal row by row at the end.', 3: 'One person asks 5 survey questions while muted; the other two read lips and lock in answers. Reveal row by row — most points wins.' } },
  { id: 'fifteen', code: 'G28', name: '$15', line: 'Fifteen bucks to pull it off. Spend wisely.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Pick one item from each category ($1–$5 each) to pull off the goal within $15.', 2: 'Take turns picking one item from each category ($1–$5) within $15. Once picked, it’s gone. Vote on who pulled it off.', 3: 'One person moderates (picks the goal, taps spoken picks); the other two draft from the shared $1–$5 menu within $15. Vote on the best build.' } },
  { id: 'auction-draft', code: 'G17', name: 'Auction draft', line: '$20 each. Bid your way to the best build.', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: 'Pick a build theme, then draw random items one at a time (neither bidder sees what’s left). $20 each for 5 items. Live or blind bidding, then vote.', 3: 'One person moderates (picks the theme, puts items up, calls sales); the other two bid with $20 for 5 items. Live or blind auction, then vote.' } },
  { id: 'family-feud', code: 'G25', name: 'Family Feud', line: 'Guess the top answers on the survey board.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 2: 'Take turns guessing survey answers. Hit = points and keep going (or switch); miss = strike. Three strikes and you’re out.', 3: 'One person hosts and sees the board to flip spoken answers; the other two guess. Hit = keep rolling, three strikes = out. Most points wins.' } },
  { id: 'fifth-grader', code: 'G26', name: 'Are You Smarter Than a 5th Grader?', line: '1st to 5th grade questions. Don’t get schooled.', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Pick a question from the board and answer it — 1st grade is 1 pt, 5th grade is 5 pts.', 2: 'Take turns picking from the board; everyone locks in privately, then reveal. One Peek and one Copy each.', 3: 'Take turns picking; everyone locks in privately, then reveal. Each player gets one Peek and one Copy (announced to the room!). Most points wins.' } },
  { id: 'blind-ranking', code: 'G4', name: 'Blind ranking', line: 'Lock each pick into a slot before seeing what’s next.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Items appear one at a time: lock each into #1–#5 (1 per slot) or S–F tiers before seeing the next. No moving later.', 2: 'Items appear one at a time; both players lock each into a slot before advancing. Compare lists at the end.', 3: 'Items appear one at a time; everyone locks each into a slot before advancing. Compare all three rankings at the end.' } },
  { id: 'tier-list', code: 'G2', name: 'Tier list', line: 'Rank anything from S to F together.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Rank solo and explain your picks.', 2: 'Build one list together; argue every placement.', 3: 'One shared list; majority breaks ties.' } },
  { id: 'snake-draft', code: 'G5', name: 'Snake draft', line: 'Take turns drafting the best 5-pick list.', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: '1v1 snake draft (1-2, 2-1, …) with custom or preset topics. Vote on the best list.', 3: 'Three-team snake draft (1-2-3, 3-2-1, …). Vote on the best list.' } },
  { id: 'guess-who-what', code: 'G30', name: 'Guess Who or What', line: 'Type a secret person or thing. Ask yes/no questions.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Each types a secret person or thing. Take turns asking yes/no questions out loud until guessed, then the holder reveals.', 3: 'Everyone types a secret person or thing. One at a time, the others ask yes/no questions out loud until guessed.' } },
  { id: 'thermostat', code: 'G19', name: 'Thermostat', line: 'Show a secret 1–10 number with face & body only.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'One holds a secret 1–10 number and acts it out silently; the other guesses. Closest wins.', 3: 'One acts out their secret 1–10 number; the other two lock in guesses. Closest wins.' } },
  { id: 'thermostat-questions', code: 'G24', name: 'Thermostat: Questions', line: 'Ask questions to figure out their 1–10 number.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'One holds a secret 1–10 number and answers prompts at that level; the other guesses.', 3: 'One answers prompts at the level of their secret 1–10 number; the others guess. Closest wins.' } },
  { id: 'most-likely-to', code: 'G6', name: 'Most Likely To', line: 'Vote on who fits the prompt.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 2: 'Vote in secret on which of you fits the prompt, then reveal.', 3: 'Vote in secret on who fits the prompt, then reveal who voted for whom.' } },
  { id: 'red-green-flag', code: 'G6b', name: 'Red Flag or Green Flag', line: 'Vote red or green — debate any split.', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Give your verdict.', 2: 'A split vote triggers a 30-second debate timer.', 3: 'Majority wins; the odd one out gets 30 seconds to defend.' } },
  { id: 'higher-lower', code: 'G7', name: 'Higher or Lower', line: 'Guess higher or lower across multiple categories.', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Keep a streak going.', 2: 'Take turns; best streak wins.', 3: 'Take turns; best streak wins.' } },
  { id: 'trivia', code: 'G18', name: 'Trivia', line: 'Lock in your guess — closest wins.', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Guess, then reveal.', 2: 'Lock in guesses privately; closest wins.', 3: 'Lock in guesses privately; closest wins.' } },
  { id: 'guess-the-price', code: 'G23', name: 'Guess the Price', line: 'Closest without going over wins.', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Try to get within 10% without going over.', 2: 'Lock in bids privately; closest without going over wins.', 3: 'Lock in bids privately; closest without going over wins.' } },
  { id: 'name-3-in-5', code: 'G20', name: 'Name 3 in 5', line: 'Name three things in five seconds.', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Category stays hidden until you hit Go — beat the 5s clock.', 2: 'Category stays hidden until Go! Take turns while the other judges.', 3: 'Category stays hidden until Go! Take turns while the others judge.' } },
  { id: 'guess-the-sound', code: 'G21', name: 'Guess the Sound', line: 'Make a sound off camera; others guess in 3 seconds.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party', routing: 'hide-video-from-guessers',
    rules: { 2: 'One makes a sound with their camera hidden; the other guesses.', 3: 'One makes a sound off camera; the other two lock in guesses.' } },
  { id: 'tell-me-without', code: 'G22', name: 'Tell Me Without Telling Me', line: 'Describe a secret word under a twist rule.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Describe a secret word under a twist rule in 60 seconds; the other guesses.', 3: 'Describe it under the twist rule; first of the other two to guess wins.' } },
];

export const clampCount = (n: number) => Math.min(3, Math.max(1, n)) as 1 | 2 | 3;
export const isPlayable = (g: Game, people: number) => people >= g.min;
export const rulesFor = (g: Game, people: number) => g.rules[clampCount(people)] ?? '';
