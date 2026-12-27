/**
 * Game catalog. Concise, calm copy (no em-dash run-ons), clear player minimums,
 * and stage layout defaults ('spotlight' for camera-first games, 'board' for table games).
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
  routing?: 'mute-asker-for-guessers' | 'hide-video-from-guessers' | 'soundproof-waiting';
};

export const GAMES: Game[] = [
  { id: 'imposter', code: 'G1', name: 'Imposter', line: 'Spot who missed the word.', min: 3, boardOnRecording: false, layout: 'spotlight', category: 'party',
    rules: { 3: 'Two players get the secret word. The imposter gets only the category and an optional hint. Give one-word clues for 3 rounds, then vote.' } },
  { id: 'imposter-question', code: 'G16', name: 'Imposter question', line: 'Spot who got a different question.', min: 3, boardOnRecording: true, layout: 'board', category: 'party',
    rules: { 3: 'Answer your question privately. Reveal answers one by one, then the reader reveals the real question before everyone votes.' } },
  { id: 'fast-money-mod', code: 'G27', name: 'Fast Money', line: 'Five survey questions against the clock.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'One player moderates and reads 5 survey questions (100-person scale). 15 seconds on the clock. Hit 140 solo to win.', 3: 'One player moderates while the other two go one at a time (15s and 20s). Player 2 is soundproofed until their turn. Repeats do not count.' } },
  { id: 'rare-air', code: 'G29', name: 'Rare Air', line: 'Score big with the rarest survey answers.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'Your answer must be on the board, and rarer answers score up to 100. Off the board scores 0. Hit 350 to win.', 3: 'Moderator runs 5 survey questions. Rarer on-board answers score higher. Player 2 is soundproofed until their turn.' } },
  { id: 'fast-money', code: 'G3', name: 'Lip Reading', line: 'Read the asker’s lips on mute.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'gameshow', routing: 'mute-asker-for-guessers',
    rules: { 2: 'One person asks 5 survey questions while muted. The other reads lips and types answers. Reveal row by row.', 3: 'One person asks 5 survey questions while muted. The other two read lips and lock answers. Highest total wins.' } },
  { id: 'fifteen', code: 'G28', name: '$15', line: 'Build the best plan on fifteen bucks.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Pick one item per category ($1 to $5) without going over $15.', 2: 'Take turns picking one item per category within $15. Once picked, it is gone. Vote on the best build.', 3: 'One person moderates while the other two draft from the shared $1 to $5 menu within $15. Vote on the winner.' } },
  { id: 'auction-draft', code: 'G17', name: 'Auction draft', line: 'Bid $20 across five mystery slots.', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: 'Pick a theme and draw mystery items one at a time. $20 budget for 5 items. Live or blind bidding, then vote.', 3: 'One person moderates and puts items up for auction. Two bidders spend $20 across 5 slots, then vote.' } },
  { id: 'family-feud', code: 'G25', name: 'Family Feud', line: 'Clear the top survey board.', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 2: 'Guess answers from a 100-person survey. A hit keeps your turn; three strikes and you are out.', 3: 'One person hosts and flips spoken hits on the board. Two players compete; three strikes and you are out.' } },
  { id: 'fifth-grader', code: 'G26', name: '5th Grader', line: 'Grade school questions that stump adults.', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Pick a grade and answer. Points equal the grade level.', 2: 'Take turns picking from the board. Lock answers privately. One Peek and one Copy each.', 3: 'Take turns picking from the board. Lock answers privately. One Peek and one Copy each.' } },
  { id: 'blind-ranking', code: 'G4', name: 'Blind ranking', line: 'Lock each item before seeing the next.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Lock each item into #1 to #5 (or S to F) before seeing what comes next.', 2: 'Everyone locks each item before advancing. Compare lists at the end.', 3: 'Everyone locks each item before advancing. Compare all three rankings at the end.' } },
  { id: 'tier-list', code: 'G2', name: 'Tier list', line: 'Rank anything from S to F.', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Build your tier list solo.', 2: 'Build one list together and debate every tier.', 3: 'Build one shared list. Majority breaks ties.' } },
  { id: 'snake-draft', code: 'G5', name: 'Snake draft', line: 'Draft the best five-item list.', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: '1v1 snake draft across 5 rounds. Vote on the best list.', 3: 'Three-player snake draft across 5 rounds. Vote on the best list.' } },
  { id: 'guess-who-what', code: 'G30', name: 'Guess Who or What', line: 'Yes or no questions to find the secret.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Type a secret person or thing. Take turns asking yes or no questions until guessed.', 3: 'Everyone types a secret person or thing. Take turns asking yes or no questions until guessed.' } },
  { id: 'thermostat', code: 'G19', name: 'Thermostat', line: 'Act out a secret 1 to 10 number.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'One acts out a secret 1 to 10 number silently. Closest guess wins.', 3: 'One acts out a secret 1 to 10 number silently. Closest guess wins.' } },
  { id: 'thermostat-questions', code: 'G24', name: 'Thermostat Q&A', line: 'Answer prompts at your secret number.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Answer prompts at the level of your secret 1 to 10 number. Closest guess wins.', 3: 'Answer prompts at the level of your secret 1 to 10 number. Closest guess wins.' } },
  { id: 'most-likely-to', code: 'G6', name: 'Most Likely To', line: 'Vote on who fits the prompt.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 2: 'Vote privately on who fits the prompt, then reveal.', 3: 'Vote privately on who fits the prompt, then reveal.' } },
  { id: 'red-green-flag', code: 'G6b', name: 'Red or Green Flag', line: 'Vote red or green and debate splits.', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Give your verdict.', 2: 'A split vote unlocks a 30-second debate clock.', 3: 'Majority wins; the odd one out gets 30 seconds to defend.' } },
  { id: 'higher-lower', code: 'G7', name: 'Higher or Lower', line: 'Keep your streak alive.', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Build the longest streak.', 2: 'Take turns guessing. Longest streak wins.', 3: 'Take turns guessing. Longest streak wins.' } },
  { id: 'trivia', code: 'G18', name: 'Trivia', line: 'Hard numbers. Closest guess wins.', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Estimate the number, then reveal.', 2: 'Lock guesses privately. Closest wins.', 3: 'Lock guesses privately. Closest wins.' } },
  { id: 'guess-the-price', code: 'G23', name: 'Guess the Price', line: 'Closest without going over.', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Aim within 10% without going over.', 2: 'Lock bids privately. Closest without going over wins.', 3: 'Lock bids privately. Closest without going over wins.' } },
  { id: 'name-3-in-5', code: 'G20', name: 'Name 3 in 5', line: 'Three tough answers in five seconds.', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Category reveals on Go. Beat the 5-second clock.', 2: 'Category reveals on Go. Take turns while the other judges.', 3: 'Category reveals on Go. Take turns while the others judge.' } },
  { id: 'guess-the-sound', code: 'G21', name: 'Guess the Sound', line: 'Make the sound off camera.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party', routing: 'hide-video-from-guessers',
    rules: { 2: 'One makes the sound with camera hidden. The other guesses.', 3: 'One makes the sound with camera hidden. The others lock guesses.' } },
  { id: 'tell-me-without', code: 'G22', name: 'Taboo Twist', line: 'Describe the word under a strict rule.', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Describe the word under the twist rule in 60 seconds.', 3: 'Describe the word under the twist rule. First to guess wins.' } },
];

export const clampCount = (n: number) => Math.min(3, Math.max(1, n)) as 1 | 2 | 3;
export const isPlayable = (g: Game, people: number) => people >= g.min;
export const rulesFor = (g: Game, people: number) => g.rules[clampCount(people)] ?? '';
