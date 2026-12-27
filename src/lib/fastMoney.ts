/**
 * Fast Money & Family Feud survey bank.
 * Authentic 100-person scale (top answers ~24–38 pts, never 85-point gimmes) with split-opinion,
 * harder questions so hitting 200 across two players (or 140 solo) actually takes sharp instincts.
 */
export type SurveyAnswer = { a: string; n: number; alt?: string[] };
export type Survey = { q: string; answers: SurveyAnswer[] };
export const SURVEY_SIZE = 100;

const S = (q: string, answers: [string, number, string[]?][]): Survey => ({ q, answers: answers.map(([a, n, alt]) => ({ a, n, alt })) });

export const SURVEYS: Survey[] = [
  S('Something people lie about on a dating profile', [
    ['Height', 28, ['tall', 'how tall']], ['Age', 21, ['old']], ['Job / income', 16, ['job', 'salary', 'money', 'work', 'career', 'income']],
    ['Photos', 12, ['pictures', 'filters', 'old photos', 'looks']], ['Weight', 8, ['body', 'fitness']], ['Hobbies', 6, ['interests', 'active', 'travel']], ['Relationship status', 4, ['single', 'married', 'ex']],
  ]),
  S('Something people pretend to understand when they really do not', [
    ['Taxes', 24, ['tax', 'filing taxes']], ['Crypto / stocks', 21, ['crypto', 'bitcoin', 'investing', 'stocks', 'finance', 'stock market']],
    ['Politics', 15, ['government', 'economy', 'economics']], ['AI / tech', 13, ['ai', 'technology', 'computers', 'coding']],
    ['Wine / coffee', 9, ['wine', 'espresso', 'whiskey']], ['Sports rules', 7, ['sports', 'offside', 'football']], ['Modern art', 5, ['art']],
  ]),
  S('A reason you would immediately walk out of a restaurant', [
    ['Bugs / pests', 28, ['roach', 'cockroach', 'rat', 'mouse', 'flies', 'bugs']], ['Rude staff', 22, ['rude waiter', 'rude', 'bad service', 'service']],
    ['Long wait', 16, ['wait', 'slow', 'crowded', 'line']], ['Bad smell', 12, ['smell', 'stink', 'odor']],
    ['Too expensive', 9, ['prices', 'price', 'menu prices', 'expensive']], ['Dirty tables', 6, ['dirty', 'unclean', 'filthy']], ['Too loud', 3, ['noise', 'loud']],
  ]),
  S('A terrible gift to receive from your partner', [
    ['Cleaning appliance', 25, ['vacuum', 'mop', 'broom', 'iron', 'cleaning']], ['Gym membership', 22, ['gym', 'workout', 'weights']],
    ['Scale', 14, ['weighing scale', 'bathroom scale']], ['Socks / underwear', 12, ['socks', 'underwear']],
    ['Nothing / forgot', 10, ['nothing', 'cash', 'gift card']], ['Regifted item', 7, ['regift', 'used']], ['Self-help book', 5, ['book', 'diet book']],
  ]),
  S('Something you never want to hear a pilot say', [
    ['Engine trouble', 27, ['engine', 'engine failure', 'mechanical', 'problem']], ['We are going down', 21, ['crash', 'brace', 'emergency', 'mayday']],
    ['Out of fuel', 15, ['fuel', 'gas', 'low fuel']], ['Lost / wrong way', 12, ['lost', 'wrong airport', 'missed']],
    ['Turning back', 10, ['turn around', 'divert', 'delay']], ['First time flying', 7, ['first flight', 'new', 'rookie']], ['Severe turbulence', 4, ['turbulence', 'storm']],
  ]),
  S('An excuse people use to cancel plans last minute', [
    ['Sick', 31, ['not feeling well', 'headache', 'stomach', 'ill', 'migraine']], ['Family emergency', 21, ['emergency', 'family']],
    ['Stuck at work', 15, ['work', 'overtime', 'boss', 'meeting']], ['Tired', 12, ['exhausted', 'fell asleep', 'sleep']],
    ['Car trouble', 8, ['car', 'flat tire', 'traffic']], ['Bad weather', 5, ['rain', 'snow', 'weather']], ['Forgot', 3, ['double booked']],
  ]),
  S('A skill everyone thinks they are better at than they actually are', [
    ['Driving', 33, ['drive', 'parallel parking']], ['Singing', 20, ['sing']], ['Cooking', 15, ['cook']],
    ['Dancing', 11, ['dance']], ['Fighting', 8, ['fight', 'self defense']], ['Giving advice', 6, ['advice', 'listening']], ['Reading people', 4, ['lying', 'judging']],
  ]),
  S('Something people hoard even though they never use it', [
    ['Old cables', 24, ['cables', 'chargers', 'wires', 'cords']], ['Plastic bags', 22, ['bags', 'grocery bags', 'tote bags']],
    ['Old clothes', 17, ['clothes', 'shirts', 'shoes']], ['Condiment packets', 12, ['sauces', 'ketchup', 'napkins', 'packets']],
    ['Cardboard boxes', 9, ['boxes', 'amazon boxes']], ['Mugs / tumblers', 7, ['mugs', 'cups', 'water bottles']], ['Books / magazines', 5, ['books', 'receipts']],
  ]),
  S('A place you would hate to run into your boss', [
    ['Job interview', 27, ['interview', 'competitor']], ['Bar / club', 22, ['bar', 'club', 'nightclub', 'drunk']],
    ['Beach / pool', 14, ['beach', 'pool', 'vacation']], ['Doctor / therapy', 12, ['doctor', 'therapist', 'hospital', 'clinic']],
    ['Date / restaurant', 10, ['date', 'tinder', 'dinner']], ['Casino', 6, ['gambling']], ['Gym / locker room', 5, ['gym', 'sauna', 'bathroom']],
  ]),
  S('Something that instantly ruins a movie in a theater', [
    ['Talking', 29, ['loud people', 'whispering', 'chatting']], ['Phone screen', 24, ['phone', 'texting', 'bright screen', 'ringing']],
    ['Crying baby', 18, ['baby', 'kids', 'crying']], ['Kicking seat', 12, ['seat', 'feet']],
    ['Loud eating', 7, ['chewing', 'popcorn', 'crunching']], ['Tall person in front', 5, ['tall person', 'blocked view']], ['Spoilers', 3, ['spoiling']],
  ]),
  S('Something people do in the car when they think nobody is watching', [
    ['Pick their nose', 34, ['nose', 'booger']], ['Sing loudly', 26, ['sing', 'karaoke', 'rap']],
    ['Talk to themselves', 14, ['talk', 'practice argument', 'yell']], ['Dance', 9, ['headbang']],
    ['Eat messily', 7, ['eat', 'fast food']], ['Fix hair / makeup', 5, ['makeup', 'mirror']], ['Curse / road rage', 3, ['swear', 'yell at drivers']],
  ]),
  S('Something you buy with good intentions and never use', [
    ['Gym membership', 27, ['gym', 'treadmill', 'weights', 'exercise equipment']], ['Fresh produce', 20, ['vegetables', 'salad', 'fruit', 'groceries']],
    ['Books', 16, ['book', 'kindle']], ['Kitchen gadget', 12, ['blender', 'air fryer', 'juicer', 'instant pot']],
    ['Planner / journal', 9, ['planner', 'notebook', 'journal']], ['Musical instrument', 7, ['guitar', 'piano']], ['Clothes with tags', 5, ['clothes', 'shoes']],
  ]),
  S('A subtle sign someone is secretly rich', [
    ['No logos / quiet luxury', 24, ['clothes', 'plain clothes', 'tailored', 'shoes', 'watch']], ['Never checks prices', 22, ['prices', 'menu', 'tips well', 'picks up check']],
    ['Lots of free time', 16, ['free time', 'doesnt work', 'travels', 'travel']], ['Nice watch', 13, ['watch', 'rolex']],
    ['Great teeth / skin', 9, ['teeth', 'skin', 'grooming']], ['Old reliable car', 7, ['car', 'understated car']], ['Calm / unbothered', 5, ['calm', 'relaxed']],
  ]),
  S('Something that always goes wrong right before a big event', [
    ['Pimple / breakout', 26, ['pimple', 'acne', 'zit', 'bad hair']], ['Stain on outfit', 22, ['stain', 'spill', 'rip', 'wardrobe']],
    ['Traffic / late', 16, ['traffic', 'flight delay', 'late']], ['Get sick', 13, ['sick', 'cold', 'fever', 'headache']],
    ['Bad weather', 9, ['rain', 'weather', 'storm']], ['Phone dies', 6, ['phone', 'battery']], ['Someone cancels', 4, ['cancel', 'flake']],
  ]),
  S('An item you should never borrow from a friend', [
    ['Toothbrush', 28], ['Underwear', 22, ['clothes', 'swimsuit']], ['Money', 18, ['cash', 'loan']],
    ['Car', 12], ['Razor', 8, ['shaver']], ['Deodorant', 5], ['Earbuds', 3, ['airpods', 'headphones']],
  ]),
  S('A reason people wake up in the middle of the night', [
    ['Bathroom', 32, ['pee', 'toilet']], ['Bad dream', 19, ['nightmare', 'dream']], ['Thirsty', 14, ['water', 'dry mouth']],
    ['Noise', 12, ['sound', 'dog', 'snoring', 'alarm']], ['Too hot / cold', 9, ['hot', 'sweating', 'cold', 'temperature']],
    ['Stress / overthinking', 7, ['anxiety', 'stress', 'worry']], ['Check phone', 4, ['phone', 'time']],
  ]),
  S('Something people judge you for within 5 seconds of entering your home', [
    ['Smell', 27, ['odor', 'scent', 'stink']], ['Cleanliness / clutter', 25, ['mess', 'clean', 'dirty', 'clutter', 'dishes']],
    ['Bathroom', 15, ['toilet', 'towels']], ['Shoes on or off', 11, ['shoes', 'carpet']],
    ['Decor / furniture', 9, ['couch', 'decor', 'tv', 'art']], ['Lighting', 5, ['lights', 'dark']], ['Pets', 4, ['dog', 'cat', 'pet hair']],
  ]),
  S('A job that sounds fun until you actually have to do it', [
    ['Game tester', 23, ['video games', 'streamer', 'youtuber', 'influencer']], ['Chef / baker', 20, ['chef', 'restaurant', 'cook', 'bartender']],
    ['Flight attendant', 16, ['pilot', 'travel']], ['Actor / musician', 13, ['actor', 'famous', 'model', 'dj']],
    ['Zookeeper / vet', 10, ['vet', 'dog walker', 'animals']], ['Event planner', 7, ['wedding planner']], ['Barista / coffee shop', 5, ['barista']],
  ]),
  S('Something people complain about even though it is free', [
    ['Wi-Fi', 31, ['wifi', 'internet']], ['Weather', 20, ['rain', 'heat', 'cold']], ['Free food / samples', 16, ['food', 'office food', 'samples', 'pizza']],
    ['Parking', 11, ['free parking']], ['Apps / ads', 9, ['youtube', 'ads', 'social media', 'software']], ['Shipping', 6, ['slow shipping']], ['Advice', 4],
  ]),
  S('Something you check twice before leaving the house', [
    ['Stove / oven', 27, ['stove', 'oven', 'burners']], ['Door locked', 24, ['lock', 'locks', 'front door']],
    ['Keys', 18, ['car keys']], ['Phone', 12], ['Wallet', 9], ['Lights / iron', 5, ['lights', 'curling iron', 'straightener']], ['Fly / outfit', 3, ['zipper', 'mirror']],
  ]),
  S('A food that is way harder to eat neatly than it should be', [
    ['Tacos', 26, ['taco', 'hard taco', 'burrito']], ['Ribs', 21, ['bbq ribs']], ['Wings', 17, ['chicken wings']],
    ['Spaghetti', 14, ['pasta', 'noodles', 'ramen']], ['Burger', 9, ['sloppy joe', 'sandwich']], ['Corn on the cob', 6, ['corn']], ['Crab / lobster', 4, ['shellfish', 'mango']],
  ]),
  S('Something people immediately do when the Wi-Fi goes out', [
    ['Restart router', 32, ['router', 'unplug', 'reset']], ['Check phone data', 22, ['phone', 'cellular', '4g', '5g', 'hotspot']],
    ['Refresh page', 16, ['refresh', 'reload', 'reconnect']], ['Ask others', 11, ['ask', 'yell', 'text']],
    ['Stare at wall', 8, ['nothing', 'wait', 'pace']], ['Play dino game', 5, ['chrome game', 'offline game']], ['Call provider', 3, ['isp', 'comcast']],
  ]),
  S('A telltale sign someone is about to quit their job', [
    ['Stops caring', 26, ['quiet quitting', 'slacking', 'lazy', 'bare minimum']], ['Takes lots of PTO', 21, ['sick days', 'pto', 'vacation', 'interviews', 'appointments']],
    ['Clears their desk', 17, ['desk', 'packing', 'personal items']], ['Dresses nicer', 13, ['suit', 'dressed up']],
    ['Updates LinkedIn', 10, ['linkedin', 'resume']], ['Secret phone calls', 7, ['phone calls', 'whispering']], ['Sudden good mood', 4, ['happy', 'smiling']],
  ]),
  S('Something people always underestimate the cost of', [
    ['Weddings', 25, ['wedding']], ['Groceries / food', 20, ['groceries', 'food', 'eating out']], ['Home repairs', 17, ['house', 'renovation', 'plumber', 'furniture', 'rugs']],
    ['Kids / childcare', 14, ['kids', 'baby', 'daycare']], ['Car repairs', 10, ['car', 'tires', 'insurance']], ['Medical bills', 7, ['hospital', 'dentist', 'healthcare']], ['Travel / flights', 4, ['vacation', 'hotel']],
  ]),
  S('Something you would be embarrassed to have in your search history', [
    ['Simple spelling', 27, ['spelling', 'basic math', 'word meaning', 'dumb question']], ['Medical symptoms', 22, ['symptoms', 'webmd', 'rash', 'health']],
    ['Stalking an ex', 18, ['ex', 'crush', 'old friend']], ['How to do basic tasks', 13, ['how to', 'boil water', 'tie tie']],
    ['Weird rabbit holes', 9, ['conspiracy', 'celebrity gossip', 'net worth']], ['Checking own name', 6, ['myself', 'own name']], ['Explicit stuff', 3],
  ]),
  S('Something that feels illegal even though it is completely legal', [
    ['Leaving a store without buying', 35, ['not buying', 'walking out', 'empty handed']], ['Driving next to a cop', 21, ['cop', 'police']],
    ['Turning on car dome light', 15, ['car light', 'interior light']], ['Taking free samples', 10, ['samples', 'extra napkins']],
    ['Calling in sick when fine', 8, ['sick day', 'mental health day']], ['Going to movies alone', 5, ['alone']], ['Using restroom without buying', 4, ['bathroom']],
  ]),
  S('A reason someone might suddenly start working out', [
    ['Breakup', 31, ['ex', 'divorce', 'heartbreak']], ['Upcoming vacation / wedding', 22, ['vacation', 'beach', 'wedding', 'summer']],
    ['Health scare', 16, ['doctor', 'health', 'scare']], ['New Year resolution', 13, ['new year', 'january']],
    ['Bad photo of themselves', 9, ['photo', 'picture', 'mirror', 'clothes tight']], ['Crush / dating', 5, ['crush', 'date']], ['Peer pressure', 2, ['friends']],
  ]),
  S('Something people lose patience with almost instantly', [
    ['Slow Wi-Fi', 29, ['internet', 'buffering', 'loading', 'slow computer']], ['Slow walkers', 21, ['walking', 'slow drivers', 'traffic']],
    ['Customer service hold', 16, ['hold', 'automated phone', 'customer service']], ['Ads / popups', 13, ['ads', 'commercials']],
    ['Long lines', 10, ['waiting', 'line', 'checkout']], ['Late people', 6, ['being late']], ['Tangled cords', 3, ['cords', 'headphones']],
  ]),
  S('Something you never want to run out of on a trip', [
    ['Phone battery', 26, ['battery', 'charger', 'power']], ['Money / card', 23, ['money', 'cash', 'credit card']],
    ['Underwear / socks', 16, ['underwear', 'clothes', 'socks']], ['Water', 13],
    ['Toilet paper', 9, ['tissues', 'wipes']], ['Gas', 7, ['fuel']], ['Medicine', 4, ['prescriptions', 'advil']],
  ]),
  S('An unwritten rule of elevator etiquette', [
    ['Face the door', 31, ['face forward', 'front']], ['No talking', 23, ['be quiet', 'silence', 'no eye contact']],
    ['Hold the door', 16, ['hold door']], ['Let people out first', 13, ['exit first', 'step aside']],
    ['Do not stand too close', 9, ['personal space', 'space']], ['No farting', 4, ['smell']], ['No speakerphone', 2, ['phone']],
  ]),
  S('Something people lie and say they have read or seen', [
    ['Terms and conditions', 30, ['terms', 'fine print', 'agreement']], ['Classic books', 22, ['books', 'shakespeare', 'bible', 'gatsby', '1984']],
    ['The Godfather / famous movies', 17, ['movies', 'godfather', 'star wars', 'citizen kane']], ['News articles', 13, ['news', 'article', 'headline']],
    ['Work emails', 9, ['emails', 'memo', 'manual']], ['Instructions', 5, ['manual', 'directions']], ['Art / documentaries', 2],
  ]),
  S('A terrible thing to realize halfway through a flight', [
    ['Forgot headphones', 28, ['headphones', 'airpods', 'earbuds']], ['Forgot charger', 19, ['charger', 'dead phone']],
    ['Forgot passport / ID', 15, ['passport', 'wallet', 'id']], ['Left stove / door unlocked', 14, ['stove', 'door', 'iron']],
    ['Middle seat next to snorer', 10, ['bad seat', 'crying baby', 'smell']], ['Forgot medication', 7, ['medicine', 'glasses']], ['Wrong bag', 4, ['luggage']],
  ]),
];

/** Re-roll a question's counts around its estimates so every game is a fresh 100-person poll. */
export function simulateSurvey(s: Survey, rand = Math.random): Survey {
  const other = 4 + Math.floor(rand() * 12);
  const w = s.answers.map((x) => x.n * (0.78 + rand() * 0.44));
  const sum = w.reduce((a, b) => a + b, 0);
  const answers = s.answers.map((x, i) => ({ ...x, n: Math.max(1, Math.round((w[i] / sum) * (SURVEY_SIZE - other))) }));
  return { q: s.q, answers: answers.sort((a, b) => b.n - a.n) };
}

export function newFastMoneyRound(count = 5, rand = Math.random): Survey[] {
  const pool = [...SURVEYS];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, count).map((s) => simulateSurvey(s, rand));
}

const STOP = new Set(['a', 'an', 'the', 'my', 'your', 'his', 'her', 'their', 'some', 'to', 'of', 'in', 'on']);
const sing = (w: string) => {
  if (w.length <= 3 || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (/(sh|ch|x|z|s)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
};
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w && !STOP.has(w)).map(sing).join(' ');

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}

/** Index of the survey answer a guess matches, or -1. Exact > contains > close spelling. */
export function matchAnswer(guess: string | undefined | null, s: Survey): number {
  const g = norm(guess ?? ''); if (!g) return -1;
  const keys = s.answers.map((x) => [x.a, ...(x.alt ?? [])].map(norm));
  const gt = g.split(' ');
  const tests: ((k: string) => boolean)[] = [
    (k) => k === g || k.replace(/ /g, '') === g.replace(/ /g, ''),
    (k) => { const kt = k.split(' '); return kt.every((w) => gt.includes(w)); },
    (k) => { const kt = k.split(' '); return g.length >= 4 && gt.every((w) => kt.includes(w)); },
    (k) => { const tol = k.length >= 8 ? 2 : k.length >= 4 ? 1 : 0; return tol > 0 && lev(g, k) <= tol; },
  ];
  for (const t of tests) { const i = keys.findIndex((ks) => ks.some(t)); if (i >= 0) return i; }
  return -1;
}

export const autoPoints = (guess: string | undefined | null, s: Survey) => { const i = matchAnswer(guess, s); return i >= 0 ? s.answers[i].n : 0; };
