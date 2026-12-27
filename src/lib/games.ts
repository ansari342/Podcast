/**
 * Game catalog. Ultra-concise lines, clear player minimums, and stage layout defaults.
 */
export type GameId =
  | 'imposter' | 'imposter-question' | 'tier-list' | 'fast-money' | 'blind-ranking' | 'auction-draft' | 'snake-draft'
  | 'most-likely-to' | 'red-green-flag' | 'higher-lower' | 'trivia' | 'thermostat' | 'thermostat-questions'
  | 'name-3-in-5' | 'guess-the-sound' | 'tell-me-without' | 'guess-the-price' | 'family-feud' | 'fifth-grader' | 'fast-money-mod' | 'fifteen' | 'rare-air' | 'guess-who-what'
  | 'wavelength' | 'hot-take' | 'two-truths' | 'bracket' | 'secret-number';

export type GameCategory = 'party' | 'draft' | 'gameshow' | 'quick';

export type Game = {
  id: GameId; code: string; name: string; line: string; min: 1 | 2 | 3; boardOnRecording: boolean;
  layout: 'board' | 'spotlight';
  category: GameCategory;
  rules: Partial<Record<1 | 2 | 3, string>>;
  routing?: 'mute-asker-for-guessers' | 'hide-video-from-guessers' | 'soundproof-waiting';
};

export const GAMES: Game[] = [
  { id: 'secret-number', code: 'G35', name: 'Secret Number', line: 'Ask questions to crack their number', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Each player gets a private secret number only they can see. Take turns asking questions aloud to figure out the other player’s number.', 3: 'Everyone gets a private secret number only they can see. Ask questions aloud to crack each other’s numbers.' } },
  { id: 'wavelength', code: 'G31', name: 'Wavelength', line: 'Hit the hidden dial target', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 2: 'One player sees the secret target on the spectrum and gives one clue aloud. The other drags the dial needle as close as possible.', 3: 'One player gives a clue for the hidden target. The other two place their needles on the dial. Closest scores up to 4 points.' } },
  { id: 'bracket', code: 'G32', name: 'Bracket', line: '8-seed knockout tournament', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Pick winners match by match until one champion stands.', 2: 'Vote head to head through an 8-seed bracket. Debate any ties.', 3: 'Vote through an 8-seed bracket. Majority advances each matchup.' } },
  { id: 'two-truths', code: 'G33', name: 'Two Truths', line: 'Spot the one fake story', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'One player enters two truths and one lie (auto-shuffled). Grill them aloud, then pick the lie.', 3: 'One player enters two truths and one lie (auto-shuffled). The others interrogate and vote on the lie.' } },
  { id: 'hot-take', code: 'G34', name: 'Hot Take', line: 'Defend the take in 45s', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 2: 'Lock your stance privately, reveal, then put the hottest take on the 45-second clock.', 3: 'Lock your stance privately, reveal, then put the minority take on the 45-second hot seat.' } },
  { id: 'imposter', code: 'G1', name: 'Imposter', line: 'Find who missed the word', min: 3, boardOnRecording: false, layout: 'spotlight', category: 'party',
    rules: { 3: 'Two players get the secret word. The imposter gets only the category and an optional hint. Give one-word clues for 3 rounds, then vote.' } },
  { id: 'imposter-question', code: 'G16', name: 'Imposter question', line: 'Spot the different question', min: 3, boardOnRecording: true, layout: 'board', category: 'party',
    rules: { 3: 'Answer privately. Reveal answers one by one, then the reader shows the real question before voting.' } },
  { id: 'fast-money-mod', code: 'G27', name: 'Fast Money', line: 'Five survey questions, fast', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'One hosts and reads 5 survey questions (100-person scale). 15s clock. Hit 140 solo to win.', 3: 'One hosts while two play one at a time (15s and 20s). Player 2 is soundproofed until their turn.' } },
  { id: 'rare-air', code: 'G29', name: 'Rare Air', line: 'Rarest survey answer wins', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow', routing: 'soundproof-waiting',
    rules: { 2: 'Must be on the board. Rarer answers score up to 100. Off the board is 0. Hit 350 to win.', 3: 'One hosts 5 survey questions. Rarer on-board answers score higher. Player 2 is soundproofed.' } },
  { id: 'fast-money', code: 'G3', name: 'Lip Reading', line: 'Read lips on mute', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'gameshow', routing: 'mute-asker-for-guessers',
    rules: { 2: 'One mouths 5 survey questions while muted. The other reads lips and types answers.', 3: 'One mouths 5 survey questions while muted. The other two read lips and lock answers.' } },
  { id: 'fifteen', code: 'G28', name: '$15', line: 'Build on fifteen bucks', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Pick one item per category ($1 to $5) within $15.', 2: 'Both draft within $15, or pick one player to host while the other builds.', 3: 'One hosts while two draft within $15, or switch Host to None so all three draft.' } },
  { id: 'auction-draft', code: 'G17', name: 'Auction draft', line: 'Bid $20 across five slots', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: 'Both bid from a mystery deck, or pick one player to host and run the auction.', 3: 'One hosts and runs the auction while two bid $20 for 5 slots, or set Host to None.' } },
  { id: 'family-feud', code: 'G25', name: 'Family Feud', line: 'Clear the survey board', min: 2, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 2: 'Both guess, or pick one player as Host to see the board and flip spoken answers.', 3: 'One hosts and flips spoken answers while two play, or set Host to None so all guess.' } },
  { id: 'fifth-grader', code: 'G26', name: '5th Grader', line: 'Grade school stumpers', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Pick a grade and answer. Points equal the grade level.', 2: 'Take turns picking. Lock answers privately. One Peek and one Copy each.', 3: 'Take turns picking. Lock answers privately. One Peek and one Copy each.' } },
  { id: 'blind-ranking', code: 'G4', name: 'Blind ranking', line: 'Rank before seeing next', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Lock each item into #1 to #5 (or S to F) before seeing what comes next.', 2: 'Everyone locks each item before advancing. Compare rankings at the end.', 3: 'Everyone locks each item before advancing. Compare all three at the end.' } },
  { id: 'tier-list', code: 'G2', name: 'Tier list', line: 'S to F together', min: 1, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 1: 'Rank solo.', 2: 'Build one list together.', 3: 'One shared list. Majority breaks ties.' } },
  { id: 'snake-draft', code: 'G5', name: 'Snake draft', line: 'Five round draft', min: 2, boardOnRecording: true, layout: 'board', category: 'draft',
    rules: { 2: '1v1 snake draft across 5 rounds. Vote on the best list.', 3: 'Three-player snake draft across 5 rounds. Vote on the best list.' } },
  { id: 'guess-who-what', code: 'G30', name: 'Guess Who or What', line: 'Yes or no guessing', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Type a secret person or thing. Ask yes or no questions until guessed.', 3: 'Everyone types a secret. Take turns asking yes or no questions until guessed.' } },
  { id: 'thermostat', code: 'G19', name: 'Thermostat', line: 'Act out 1 to 10', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Act out a secret 1 to 10 number silently. Closest guess wins.', 3: 'Act out a secret 1 to 10 number silently. Closest guess wins.' } },
  { id: 'thermostat-questions', code: 'G24', name: 'Thermostat Q&A', line: 'Answer at 1 to 10', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Answer prompts at your secret 1 to 10 level. Closest guess wins.', 3: 'Answer prompts at your secret 1 to 10 level. Closest guess wins.' } },
  { id: 'most-likely-to', code: 'G6', name: 'Most Likely To', line: 'Vote who fits', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 2: 'Vote privately, then reveal.', 3: 'Vote privately, then reveal.' } },
  { id: 'red-green-flag', code: 'G6b', name: 'Red or Green Flag', line: 'Red or green vote', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Give your verdict.', 2: 'Split vote unlocks a 30s debate clock.', 3: 'Majority wins. Odd one out gets 30s to defend.' } },
  { id: 'higher-lower', code: 'G7', name: 'Higher or Lower', line: 'Keep your streak', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Keep a streak going.', 2: 'Take turns. Longest streak wins.', 3: 'Take turns. Longest streak wins.' } },
  { id: 'trivia', code: 'G18', name: 'Trivia', line: 'Hard numbers', min: 1, boardOnRecording: true, layout: 'board', category: 'quick',
    rules: { 1: 'Estimate the number, then reveal.', 2: 'Lock guesses privately. Closest wins.', 3: 'Lock guesses privately. Closest wins.' } },
  { id: 'guess-the-price', code: 'G23', name: 'Guess the Price', line: 'Closest without going over', min: 1, boardOnRecording: true, layout: 'board', category: 'gameshow',
    rules: { 1: 'Aim within 10% without going over.', 2: 'Lock bids privately. Closest without going over wins.', 3: 'Lock bids privately. Closest without going over wins.' } },
  { id: 'name-3-in-5', code: 'G20', name: 'Name 3 in 5', line: 'Three tough answers in 5s', min: 1, boardOnRecording: true, layout: 'spotlight', category: 'quick',
    rules: { 1: 'Prompt reveals when you start the 5-second clock. Name 3 before time runs out.', 2: 'Take turns moderating. Moderator reads the prompt, starts the 5s clock, and awards the point.', 3: 'Rotate player and moderator each turn. Moderator reads the prompt, starts 5s, and decides the point.' } },
  { id: 'guess-the-sound', code: 'G21', name: 'Guess the Sound', line: 'Off-camera sound', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party', routing: 'hide-video-from-guessers',
    rules: { 2: 'Make the sound with camera hidden. The other guesses.', 3: 'Make the sound with camera hidden. Others guess.' } },
  { id: 'tell-me-without', code: 'G22', name: 'Taboo Twist', line: 'Describe under a rule', min: 2, boardOnRecording: true, layout: 'spotlight', category: 'party',
    rules: { 2: 'Describe the word under the twist rule in 60s.', 3: 'Describe under the twist rule. First to guess wins.' } },
];

export const clampCount = (n: number) => Math.min(3, Math.max(1, n)) as 1 | 2 | 3;
export const isPlayable = (g: Game, people: number) => people >= g.min;
export const rulesFor = (g: Game, people: number) => g.rules[clampCount(people)] ?? '';
