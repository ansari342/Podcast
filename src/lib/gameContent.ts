/** Content packs for the games (G10). Tuned to be harder, sharper, and funnier on a podcast. */

export const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const shuffle = <T,>(a: readonly T[]): T[] => { const c = [...a]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; };

export const IMPOSTER: Record<string, string[]> = {
  'Brands & Stores': ['Costco', 'IKEA', 'Trader Joe’s', 'Sephora', 'Blockbuster', 'Whole Foods', 'Waffle House', '7-Eleven'],
  'Places & Situations': ['DMV', 'TSA Checkpoint', 'Jury Duty', 'Escape Room', 'Sauna', 'Casino Buffet', 'Wedding Open Bar', 'Waiting Room'],
  'Jobs & Roles': ['Bouncer', 'Sommelier', 'Auctioneer', 'Air Traffic Controller', 'Paparazzi', 'Stunt Double', 'Referee', 'Mortician'],
  'Movies': ['Parasite', 'Whiplash', 'Inception', 'The Truman Show', 'Interstellar', 'Get Out', 'Ratatouille', 'Catch Me If You Can'],
  'Everyday Objects': ['Bidet', 'Air Fryer', 'White Noise Machine', 'Lint Roller', 'Thermos', 'Shoehorn', 'Foam Roller', 'Stud Finder'],
  'Animals': ['Platypus', 'Chameleon', 'Honey Badger', 'Mantis Shrimp', 'Sloth', 'Peacock', 'Capybara', 'Pufferfish'],
  'Apps & Tech': ['Venmo', 'Airbnb', 'LinkedIn', 'Strava', 'Zillow', 'Waze', 'Duolingo', 'Shazam'],
  'Sports & Games': ['Curling', 'Fencing', 'Darts', 'Water Polo', 'Chess Boxing', 'Cricket', 'Formula 1', 'Sumo'],
};

/** Subtle hints for the imposter (never dead giveaways). */
export const IMPOSTER_HINTS: Record<string, string> = {
  'Costco': 'Card', 'IKEA': 'Path', 'Trader Joe’s': 'Parking', 'Sephora': 'Samples', 'Blockbuster': 'Rewind', 'Whole Foods': 'Receipt', 'Waffle House': '3 AM', '7-Eleven': 'Corner',
  'DMV': 'Ticket', 'TSA Checkpoint': 'Tray', 'Jury Duty': 'Mail', 'Escape Room': 'Clock', 'Sauna': 'Wood', 'Casino Buffet': 'Plate', 'Wedding Open Bar': 'Line', 'Waiting Room': 'Magazines',
  'Bouncer': 'List', 'Sommelier': 'Swirl', 'Auctioneer': 'Pace', 'Air Traffic Controller': 'Screen', 'Paparazzi': 'Flash', 'Stunt Double': 'Angle', 'Referee': 'Whistle', 'Mortician': 'Quiet',
  'Parasite': 'Stairs', 'Whiplash': 'Tempo', 'Inception': 'Spin', 'The Truman Show': 'Sky', 'Interstellar': 'Time', 'Get Out': 'Cup', 'Ratatouille': 'Taste', 'Catch Me If You Can': 'Checks',
  'Bidet': 'Dial', 'Air Fryer': 'Basket', 'White Noise Machine': 'Static', 'Lint Roller': 'Peel', 'Thermos': 'Seal', 'Shoehorn': 'Heel', 'Foam Roller': 'Floor', 'Stud Finder': 'Beep',
  'Platypus': 'Mix', 'Chameleon': 'Blend', 'Honey Badger': 'Fearless', 'Mantis Shrimp': 'Punch', 'Sloth': 'Grip', 'Peacock': 'Display', 'Capybara': 'Calm', 'Pufferfish': 'Expand',
  'Venmo': 'Split', 'Airbnb': 'Rules', 'LinkedIn': 'Humble', 'Strava': 'Route', 'Zillow': 'Browse', 'Waze': 'Alert', 'Duolingo': 'Reminder', 'Shazam': 'Listen',
  'Curling': 'Sweep', 'Fencing': 'Touch', 'Darts': 'Math', 'Water Polo': 'Tread', 'Chess Boxing': 'Switch', 'Cricket': 'Tea', 'Formula 1': 'Seconds', 'Sumo': 'Ring',
};

/** Imposter question pairs: [real question, imposter question]. */
export const IMPOSTER_QUESTIONS: [string, string][] = [
  ['Who in this room would survive longest in a zombie apocalypse?', 'Who in this room would be the worst roommate?'],
  ['Which celebrity would you want as your dad?', 'Which celebrity would you want to fight?'],
  ['Who is the funniest person you know personally?', 'Who would you call to help you hide a body?'],
  ['Which celebrity do you think smells the best?', 'Which celebrity would be the worst at a group project?'],
  ['Who is the GOAT of any sport?', 'Which athlete would you trust to babysit?'],
  ['Which famous person would you want to get stuck in an elevator with?', 'Which famous person do you think is secretly really mean?'],
  ['Who in this room would make the best president?', 'Who in this room would go viral for the wrong reason?'],
  ['Which cartoon character would you date?', 'Which cartoon character would you trust with your bank account?'],
  ['Who is the most overrated musician right now?', 'Which musician would you want playing at your funeral?'],
  ['Where would you go on a honeymoon?', 'Where would you hide if you robbed a bank?'],
  ['What is the most overrated vacation spot?', 'Where would you never want to live?'],
  ['Where is the best place to propose?', 'Where is the worst place to get dumped?'],
  ['What is your go-to late-night snack?', 'What food would you bring to a funeral?'],
  ['What is the most overrated food?', 'What food would you eat for your last meal?'],
  ['What is the worst thing to order on a first date?', 'What is the best hangover food?'],
  ['What food could you eat every day for a month?', 'What food would you ban from the planet?'],
  ['What drink do you order to look cool?', 'What drink do you secretly love but are embarrassed by?'],
  ['What is the first thing you would buy if you won the lottery?', 'What is something you would buy to impress someone?'],
  ['What is the most useless thing in your house?', 'What would you grab first in a fire?'],
  ['What is your hidden talent?', 'What skill would you put on a fake résumé?'],
  ['What app do you open first in the morning?', 'What app would you delete forever if you had to?'],
  ['What song would you walk out to in a boxing match?', 'What song would you play to clear out a party?'],
  ['What animal would you be?', 'What animal would you want to fight?'],
  ['What would your wrestling name be?', 'What would you name your first kid?'],
  ['What is the worst job you can imagine?', 'What job would you be secretly great at?'],
  ['What is a dealbreaker in a relationship?', 'What would get you fired on day one?'],
  ['How many hours of sleep do you need?', 'How many hours could you play video games straight?'],
  ['What is a good age to get married?', 'What is a good age to retire?'],
  ['How much would you spend on a first date?', 'How much would you spend on sneakers?'],
  ['How many push-ups can you do?', 'How many tacos could you eat in one sitting?'],
];

export const TIER_LISTS: { topic: string; items: string[] }[] = [
  { topic: 'Fast food chains', items: ['McDonald’s', 'Chick-fil-A', 'In-N-Out', 'Taco Bell', 'Wendy’s', 'Popeyes', 'Chipotle', 'Five Guys', 'Burger King', 'Subway'] },
  { topic: 'Breakfast foods', items: ['Pancakes', 'Waffles', 'Bagel', 'Omelette', 'Cereal', 'Avocado toast', 'French toast', 'Breakfast burrito', 'Oatmeal', 'Croissant'] },
  { topic: 'Airlines', items: ['Delta', 'United', 'American', 'Southwest', 'JetBlue', 'Alaska', 'Spirit', 'Emirates', 'Qatar', 'Frontier'] },
  { topic: 'Ice cream flavors', items: ['Vanilla', 'Chocolate', 'Mint chip', 'Cookie dough', 'Pistachio', 'Strawberry', 'Rocky road', 'Butter pecan', 'Cookies & cream', 'Mango'] },
  { topic: 'Social apps', items: ['Instagram', 'TikTok', 'YouTube', 'X', 'Snapchat', 'Reddit', 'LinkedIn', 'Facebook', 'Threads', 'BeReal'] },
  { topic: 'Pizza toppings', items: ['Pepperoni', 'Pineapple', 'Mushroom', 'Olives', 'Sausage', 'Jalapeño', 'Onion', 'Chicken', 'Anchovies', 'Bell pepper'] },
  { topic: 'Holidays', items: ['Thanksgiving', 'Christmas', 'Eid', 'New Year’s Eve', 'Halloween', 'July 4th', 'Valentine’s Day', 'Birthday', 'Super Bowl Sunday', 'Labor Day'] },
  { topic: 'Chores', items: ['Dishes', 'Laundry', 'Vacuuming', 'Cleaning the bathroom', 'Taking out trash', 'Grocery shopping', 'Making the bed', 'Cooking', 'Mowing the lawn', 'Folding clothes'] },
];

export const BLIND_RANKING: { topic: string; items: string[] }[] = [
  { topic: 'Superpowers', items: ['Flight', 'Invisibility', 'Teleportation', 'Mind reading', 'Super strength', 'Time travel', 'Healing', 'Shape-shifting'] },
  { topic: 'Desserts', items: ['Cheesecake', 'Brownie', 'Ice cream', 'Tiramisu', 'Apple pie', 'Baklava', 'Donut', 'Churros'] },
  { topic: 'Cities to live in', items: ['New York', 'London', 'Tokyo', 'Dubai', 'Miami', 'Paris', 'San Francisco', 'Toronto'] },
  { topic: 'Cars', items: ['Tesla Model 3', 'Toyota Camry', 'Porsche 911', 'Jeep Wrangler', 'Honda Civic', 'Range Rover', 'Ford F-150', 'BMW M3'] },
  { topic: 'Pets', items: ['Dog', 'Cat', 'Parrot', 'Hamster', 'Fish', 'Rabbit', 'Snake', 'Turtle'] },
  { topic: 'Movie genres', items: ['Comedy', 'Horror', 'Action', 'Romance', 'Sci-fi', 'Documentary', 'Thriller', 'Animated'] },
  { topic: 'Drinks', items: ['Coffee', 'Boba', 'Orange juice', 'Lemonade', 'Coke', 'Matcha', 'Chai', 'Sparkling water'] },
];

export const BUILD_POOLS: { cat: string; items: string[] }[] = [
  { cat: 'Build a prison cell', items: ['Flat-screen TV', 'PlayStation', 'Mini fridge', 'King-size bed', 'Cellmate who cooks', 'Cellmate who never talks', 'Half-dug escape tunnel', 'Pet rat', 'Unlimited ramen', 'Window with a view', 'Contraband phone', 'Weight bench', 'A spoon', 'Guard who owes you a favor', 'Noise-cancelling headphones', 'Lawyer on speed dial', 'Commissary card that never runs out'] },
  { cat: 'Build an outfit', items: ['Jordan 1s', 'Crocs', 'Cowboy hat', 'Leather jacket', 'Gold chain', 'Fanny pack', 'Tuxedo jacket', 'Cargo shorts', 'Silk durag', 'Rolex', 'Sunglasses at night', 'Puffer vest', 'Grey sweatpants', 'Socks with sandals', 'Bucket hat', 'Designer belt', 'Varsity jacket'] },
  { cat: 'Build a desert island kit', items: ['Machete', 'Volleyball friend', 'Fishing rod', 'Lighter', 'Satellite phone (one call)', 'Tent', 'Survival expert', 'Celebrity chef', 'Solar charger', 'Water filter', 'Hammock', 'Flare gun', 'Boat with no motor', 'Year of canned beans', 'Duct tape', 'Speaker with one album'] },
  { cat: 'Build a dream house', items: ['Indoor pool', 'Bowling alley', 'Home theater', 'Slide instead of stairs', 'Rooftop basketball court', 'Walk-in fridge', 'Secret bookshelf room', 'Personal chef', 'Aquarium wall', 'Recording studio', 'Gaming room', '10-car garage', 'Helipad', 'Treehouse', 'Butler', 'Sauna'] },
  { cat: 'Build a heist crew', items: ['Hacker', 'Getaway driver', 'Master of disguise', 'Safecracker', 'Inside man', 'Your mom', 'Pickpocket', 'Explosives expert', 'Lookout', 'Smooth talker', 'Lawyer', 'Retired cop', 'Acrobat', 'Guy who knows a guy', 'Getaway helicopter'] },
  { cat: 'Build the perfect first date', items: ['Fancy steakhouse', 'Food truck', 'Bowling', 'Rooftop bar', 'Picnic in the park', 'Mini golf', 'Arcade', 'Karaoke', 'Cooking class', 'Sunset hike', 'Movie theater', 'Ice skating', 'Escape room', 'Uber Black', 'Flowers', 'Live band', 'Dessert spot'] },
  { cat: 'Build a zombie squad', items: ['Katana', 'Shotgun', 'Armored truck', 'Underground bunker', 'Medic', 'Farmer', 'Mechanic', 'German shepherd', 'Baseball bat', 'Crossbow', 'Generator', 'Canned food stash', 'Walkie-talkies', 'Motorcycle', 'Chainsaw', 'Navy SEAL'] },
  { cat: 'Build a gas station haul', items: ['Slurpee', 'Taquitos', 'Hot Cheetos', 'Beef jerky', 'Energy drink', 'Roller hot dog', 'Arizona tea', 'Honey bun', 'Sunflower seeds', 'Lottery ticket', 'Gas station sushi', 'Pickle in a bag', 'Takis', 'Pizza slice', 'Gum', 'Phone charger'] },
  { cat: 'Build a road trip car', items: ['Convertible', 'Minivan', 'Aux cord', 'Cooler of snacks', 'All-night driver', 'DJ friend', 'Perfect GPS', 'Massage seats', 'Endless gas tank', 'Sunroof', 'Back seat TV', 'Karaoke mic', 'Spare tire', 'Neck pillow', 'Beef jerky', 'Mechanic in trunk'] },
];

export const DRAFT_POOLS: { cat: string; items: string[] }[] = [
  ...BUILD_POOLS,
  { cat: 'Fast food restaurants', items: ['McDonald’s', 'Chick-fil-A', 'In-N-Out', 'Taco Bell', 'Wendy’s', 'Popeyes', 'Chipotle', 'Five Guys', 'Raising Cane’s', 'Shake Shack', 'Panda Express', 'Wingstop', 'Jersey Mike’s', 'Sweetgreen', 'KFC'] },
  { cat: 'NBA players (all time)', items: ['Michael Jordan', 'LeBron James', 'Kobe Bryant', 'Magic Johnson', 'Larry Bird', 'Shaquille O’Neal', 'Tim Duncan', 'Stephen Curry', 'Kevin Durant', 'Kareem Abdul-Jabbar', 'Hakeem Olajuwon', 'Nikola Jokić', 'Giannis Antetokounmpo', 'Wilt Chamberlain', 'Bill Russell'] },
  { cat: 'Snacks', items: ['Takis', 'Hot Cheetos', 'Doritos', 'Oreos', 'Goldfish', 'Pringles', 'Lay’s', 'Sour Patch Kids', 'Popcorn', 'Kit Kat', 'Reese’s', 'Funyuns', 'Skittles', 'Pretzels', 'Trail mix'] },
  { cat: 'Movies', items: ['The Dark Knight', 'Inception', 'The Godfather', 'Titanic', 'Interstellar', 'Avengers: Endgame', 'Toy Story', 'Spirited Away', 'Pulp Fiction', 'The Matrix', 'Gladiator', 'Forrest Gump', 'Top Gun: Maverick', 'Jurassic Park', 'The Lion King'] },
  { cat: 'Vacation spots', items: ['Bali', 'Tokyo', 'Paris', 'Maldives', 'Cancún', 'Iceland', 'Hawaii', 'Dubai', 'Amalfi Coast', 'Santorini', 'Cape Town', 'Istanbul', 'Banff', 'Marrakech', 'New York'] },
];

export const SNAKE_CATEGORIES: string[] = [
  'Best fast food items', 'Greatest rappers', 'Best TV shows ever', 'Best NBA players right now', 'Best desserts', 'Best road-trip snacks',
  'Best movie franchises', 'Best cities in the US', 'Most useful apps', 'Best Pixar movies', 'Worst minor inconveniences', 'Best villains ever',
];

export const MOST_LIKELY: string[] = [
  'Most likely to become famous by accident', 'Most likely to forget a close friend’s birthday', 'Most likely to survive a zombie apocalypse', 'Most likely to cry at a commercial',
  'Most likely to start a cult without realizing', 'Most likely to get lost in their own city', 'Most likely to miss their own flight', 'Most likely to be late to their own wedding',
  'Most likely to win a reality show', 'Most likely to adopt five dogs', 'Most likely to disappear and move abroad', 'Most likely to get cancelled over a dumb joke',
  'Most likely to eat something off the floor', 'Most likely to run a marathon on zero training', 'Most likely to reply three weeks late', 'Most likely to argue with a referee',
  'Most likely to fall asleep at a party', 'Most likely to buy something dumb on impulse', 'Most likely to survive alone in the woods', 'Most likely to quit their job tomorrow',
];

export const FLAGS: string[] = [
  'Claps when the plane lands', 'Does not like dogs', 'Texts in full paragraphs with punctuation', 'Still uses a flip phone',
  'Splits a $40 bill to the cent', 'Best friends with their ex', 'Has never seen Star Wars', 'Wakes up at 5 AM on weekends',
  'Puts ketchup on steak', 'Never tips at coffee shops', 'Has 40,000 unread emails', 'Calls instead of texting every time',
  'Watches movies on 2x speed', 'Posts every meal online', 'Keeps their phone ringtone on full volume', 'Does taxes on January 1st',
  'Drinks zero water, only soda', 'Narrates their own gym sets', 'Brings their own pillow to a hotel', 'Reclines their seat immediately on takeoff',
];

export type HigherLowerPack = { name: string; unit: string; prefix?: string; items: { name: string; value: number }[] };

export const HEIGHTS: { name: string; value: number }[] = [
  { name: 'Burj Khalifa', value: 828 }, { name: 'Merdeka 118', value: 679 }, { name: 'Tokyo Skytree', value: 634 }, { name: 'Shanghai Tower', value: 632 },
  { name: 'CN Tower', value: 553 }, { name: 'One World Trade Center', value: 541 }, { name: 'Taipei 101', value: 508 }, { name: 'Petronas Towers', value: 452 },
  { name: 'Empire State Building (tip)', value: 443 }, { name: 'Willis Tower', value: 442 }, { name: 'Eiffel Tower', value: 330 }, { name: 'The Shard', value: 310 },
  { name: 'Golden Gate Bridge tower', value: 227 }, { name: 'Gateway Arch', value: 192 }, { name: 'Space Needle', value: 184 }, { name: 'Washington Monument', value: 169 },
  { name: 'Great Pyramid of Giza', value: 139 }, { name: 'Big Ben', value: 96 }, { name: 'Statue of Liberty (with base)', value: 93 }, { name: 'Leaning Tower of Pisa', value: 56 },
];

export const HIGHER_LOWER_PACKS: HigherLowerPack[] = [
  { name: 'Landmarks', unit: 'm', items: HEIGHTS },
  { name: 'Populations', unit: 'M', items: [
    { name: 'India', value: 1440 }, { name: 'China', value: 1410 }, { name: 'United States', value: 340 }, { name: 'Indonesia', value: 280 },
    { name: 'Pakistan', value: 245 }, { name: 'Nigeria', value: 228 }, { name: 'Brazil', value: 217 }, { name: 'Bangladesh', value: 174 },
    { name: 'Russia', value: 144 }, { name: 'Ethiopia', value: 132 }, { name: 'Mexico', value: 129 }, { name: 'Japan', value: 123 },
    { name: 'Philippines', value: 118 }, { name: 'Egypt', value: 114 }, { name: 'Vietnam', value: 100 }, { name: 'Turkey', value: 86 },
    { name: 'Germany', value: 84 }, { name: 'Thailand', value: 72 }, { name: 'United Kingdom', value: 68 }, { name: 'South Korea', value: 52 },
  ] },
  { name: 'Box Office', unit: 'M', prefix: '$', items: [
    { name: 'Avatar', value: 2923 }, { name: 'Avengers: Endgame', value: 2799 }, { name: 'Titanic', value: 2264 }, { name: 'Star Wars: Force Awakens', value: 2071 },
    { name: 'Spider-Man: No Way Home', value: 1921 }, { name: 'Inside Out 2', value: 1698 }, { name: 'Jurassic World', value: 1671 }, { name: 'The Lion King (2019)', value: 1656 },
    { name: 'Top Gun: Maverick', value: 1495 }, { name: 'Barbie', value: 1445 }, { name: 'Super Mario Bros. Movie', value: 1362 }, { name: 'Black Panther', value: 1349 },
    { name: 'Frozen', value: 1285 }, { name: 'Joker', value: 1079 }, { name: 'The Dark Knight', value: 1006 }, { name: 'Oppenheimer', value: 976 },
    { name: 'Finding Nemo', value: 941 }, { name: 'Inception', value: 839 }, { name: 'Interstellar', value: 731 }, { name: 'The Godfather', value: 250 },
  ] },
  { name: 'Years', unit: '', items: [
    { name: 'Fax machine invented', value: 1843 }, { name: 'Coca-Cola invented', value: 1886 }, { name: 'Nintendo founded', value: 1889 }, { name: 'First McDonald’s', value: 1940 },
    { name: 'Lego brick patented', value: 1958 }, { name: 'First Moon landing', value: 1969 }, { name: 'Apple founded', value: 1976 }, { name: 'Pac-Man released', value: 1980 },
    { name: 'World Wide Web invented', value: 1989 }, { name: 'PlayStation 1 released', value: 1994 }, { name: 'Amazon founded', value: 1994 }, { name: 'Netflix founded', value: 1997 },
    { name: 'Google founded', value: 1998 }, { name: 'Wikipedia launched', value: 2001 }, { name: 'YouTube launched', value: 2005 }, { name: 'First iPhone', value: 2007 },
    { name: 'Minecraft first release', value: 2009 }, { name: 'Instagram launched', value: 2010 }, { name: 'TikTok (Douyin) launched', value: 2016 }, { name: 'ChatGPT launched', value: 2022 },
  ] },
];

/** Hard estimation trivia — surprising numbers where players have to reason, not recite gimmes. */
export const TRIVIA: { q: string; a: string; n?: number }[] = [
  { q: 'How many muscles are in an elephant’s trunk?', a: 'About 40,000', n: 40000 },
  { q: 'What year was the fax machine invented?', a: '1843 (Alexander Bain)', n: 1843 },
  { q: 'How many dimples are on a standard golf ball?', a: '336 (typically 300–500)', n: 336 },
  { q: 'How long did the shortest war in history last, in minutes?', a: '38 minutes (Anglo-Zanzibar War)', n: 38 },
  { q: 'How many steps does it take to climb the Eiffel Tower?', a: '1,665 steps', n: 1665 },
  { q: 'What year did teaching begin at Oxford University?', a: '1096', n: 1096 },
  { q: 'How deep is the Mariana Trench, in meters?', a: '10,984 m', n: 10984 },
  { q: 'Roughly how many islands does Sweden have?', a: '267,570 islands', n: 267570 },
  { q: 'How many McDonald’s locations exist worldwide?', a: 'About 41,800', n: 41800 },
  { q: 'How many miles of blood vessels are in an adult human body?', a: 'About 60,000 miles', n: 60000 },
  { q: 'How many taste buds does the average human tongue have?', a: 'About 10,000', n: 10000 },
  { q: 'How many times does the average human heart beat in one day?', a: 'About 100,000 times', n: 100000 },
  { q: 'What year was Nintendo founded?', a: '1889 (as a playing card company)', n: 1889 },
  { q: 'How many commercial flights take off worldwide on an average day?', a: 'About 100,000 flights', n: 100000 },
  { q: 'How many Earths could fit inside the Sun?', a: 'About 1,300,000', n: 1300000 },
  { q: 'How many feet tall is the Statue of Liberty (ground to torch)?', a: '305 feet', n: 305 },
  { q: 'How many stitches are on an official MLB baseball?', a: '108 double stitches', n: 108 },
  { q: 'How many minutes long is the entire Lord of the Rings Extended Trilogy?', a: '683 minutes (11h 23m)', n: 683 },
  { q: 'In what year was the first webcam ever turned on (to watch a coffee pot)?', a: '1991', n: 1991 },
  { q: 'How many ridges are on the edge of a US quarter?', a: '119 ridges', n: 119 },
  { q: 'How fast does a sneeze travel, in miles per hour?', a: 'About 100 mph', n: 100 },
  { q: 'How many Lego bricks are manufactured every second?', a: 'About 1,140 bricks per second', n: 1140 },
];

export const THERMO_PROMPTS: string[] = [
  'Give me a fast food chain', 'Give me a city', 'Give me a car', 'Give me a movie', 'Give me a celebrity',
  'Give me a breakfast food', 'Give me an animal', 'Give me a vacation spot', 'Give me a song', 'Give me a phone app', 'Give me a dessert', 'Give me a superhero',
];

/** Comedy-first 5-second prompts: instant to grasp, hilarious panicked answers under a 5s clock. */
export const NAME3: string[] = [
  'Terrible things to say on a first date', 'Things you should never say to a cop', 'Reasons to get kicked out of a Walmart', 'Animals you think you could beat in a fight',
  'Celebrities you think you could beat in a fight', 'Terrible names for a baby', 'Bad excuses for missing a friend’s wedding', 'Awful gifts to get your mom',
  'Things you do when nobody is watching', 'Things you never want to hear from your doctor', 'Things you never want to hear a pilot say', 'Lies everyone tells on a résumé',
  'Things you should never bring to a job interview', 'Weird places to fall asleep', 'Things that would ruin a wedding', 'Terrible superpowers to be stuck with',
  'Excuses to leave a party early', 'Things that make you look instantly guilty', 'Worst foods to eat on a first date', 'Bad things to yell in a quiet library',
  'Signs someone is secretly rich', 'Signs someone is definitely broke', 'Things to grab first in a zombie apocalypse', 'Bad places to run into your ex',
  'Weird things to keep in your car trunk', 'Petty reasons to unfollow someone', 'Things that instantly make someone unattractive', 'Bad things to say right before surgery',
  'Things people brag about that nobody cares about', 'Reasons to get fired on day one', 'Things people pretend to like to seem classy', 'Bad things to put on a dating profile',
  'Things you would do if invisible for an hour', 'Dumb ways to spend $10,000 in one day', 'Things that feel illegal but are legal', 'Worst places to run out of gas',
  'Things you should never borrow from a friend', 'Weird hobbies to bring up on a first date', 'Things your parents still yell at you about', 'Reasons to break up over text',
];

export const SOUNDS_TO_MAKE: string[] = [
  'A dial-up modem', 'A dolphin', 'A chainsaw', 'A car that will not start', 'A microwave finishing', 'Popcorn popping',
  'A creaky door', 'A phone vibrating on wood', 'A seagull', 'A helicopter', 'A whistling kettle', 'A golf swing',
  'Rain on a tin roof', 'A camera shutter', 'A train horn', 'A zipper', 'A lightsaber', 'A bowling strike',
  'A cork popping', 'A printer jamming', 'A mosquito near your ear', 'An ATM dispensing cash',
];

/** Harder abstract words + genuinely tough twist rules. */
export const TELL_WORDS: string[] = [
  'Deja vu', 'Procrastination', 'Jet lag', 'Nostalgia', 'Plot twist', 'Third wheel', 'Small talk', 'Ghosting',
  'Humblebrag', 'Imposter syndrome', 'Doomscrolling', 'Parallel parking', 'Awkward silence', 'Catfishing', 'Gatekeeping', 'FOMO',
  'Submarine', 'Mirage', 'Avalanche', 'Origami', 'Quicksand', 'Bouncer', 'Hangover', 'Alibi',
];
export const TELL_TWISTS: string[] = [
  'No words containing the letter E', 'Max 3 words per clue', 'Only ask questions', 'One-syllable words only', 'No hand gestures',
  'Every clue must rhyme', 'Speak like a sports announcer', 'No adjectives allowed', 'Whisper only', 'You cannot say “it” or “thing”',
];

/** Harder Guess the Price: wild real-world prices mixed with iconic tech launches. */
export const PRICES: { item: string; price: number; wiki: string }[] = [
  { item: 'Formula 1 carbon steering wheel', price: 50000, wiki: 'Formula One car' },
  { item: 'Standard US traffic intersection signal setup', price: 80000, wiki: 'Traffic light' },
  { item: 'Steinway Model D concert grand piano', price: 220000, wiki: 'Steinway & Sons' },
  { item: 'NASA spacesuit (EMU)', price: 12000000, wiki: 'Extravehicular Mobility Unit' },
  { item: 'Original Apple Macintosh (1984)', price: 2495, wiki: 'Macintosh 128K' },
  { item: 'First iPhone, 4 GB (2007)', price: 499, wiki: 'iPhone (1st generation)' },
  { item: 'Apple Vision Pro (2024)', price: 3499, wiki: 'Apple Vision Pro' },
  { item: 'Motorola DynaTAC 8000X, first cell phone (1983)', price: 3995, wiki: 'Motorola DynaTAC' },
  { item: 'DeLorean DMC-12 (1981)', price: 25000, wiki: 'DeLorean DMC-12' },
  { item: 'Segway PT launch price (2001)', price: 4950, wiki: 'Segway' },
  { item: '18k Gold Apple Watch Edition (2015)', price: 10000, wiki: 'Apple Watch (1st generation)' },
  { item: 'Mac Pro base model (2019)', price: 5999, wiki: 'Mac Pro' },
  { item: 'Original Tesla Roadster (2008)', price: 109000, wiki: 'Tesla Roadster (first generation)' },
  { item: 'Ford Model T (1908)', price: 850, wiki: 'Ford Model T' },
  { item: 'Original Game Boy (1989)', price: 89.99, wiki: 'Game Boy' },
  { item: 'Original iPod (2001)', price: 399, wiki: 'iPod Classic' },
  { item: 'Nintendo 64 (1996)', price: 199, wiki: 'Nintendo 64' },
  { item: 'Sony PlayStation 3, 60 GB launch (2006)', price: 599, wiki: 'PlayStation 3' },
  { item: 'Commercial Boeing 737 MAX 8 (list price)', price: 121600000, wiki: 'Boeing 737 MAX' },
  { item: 'Zamboni ice resurfacer (new)', price: 150000, wiki: 'Ice resurfacer' },
];

export const TOPICS_EVERGREEN: string[] = [
  'Is it ever okay to recline your seat on a plane?', 'Would you rather be famous or rich?', 'Is a hot dog a sandwich?',
  'Should tipping be replaced with higher wages?', 'Is working from home better than the office?', 'What is the most overrated city?',
  'Would you take a one-way trip to Mars?', 'Is college still worth it?', 'Is AI going to take our jobs?', 'Best decade for music?',
  'Should you split the bill on a first date?', 'Is it rude to keep your phone on the table at dinner?',
];

/** Wavelength spectrum pairs: [left 0%, right 100%]. */
export const WAVELENGTH_SPECTRUMS: [string, string][] = [
  ['Harmless white lie', 'Instant breakup'],
  ['Normal at 9 AM', 'Psychopath at 9 AM'],
  ['Overrated', 'Underrated'],
  ['Worst first date', 'Best first date'],
  ['Broke energy', 'Secretly rich'],
  ['Easy to fight', 'Would destroy you'],
  ['Guilty pleasure', 'Actually embarrassing'],
  ['Normal pet', 'Felony pet'],
  ['Great name for a dog', 'Great name for a baby'],
  ['Zero skill', 'Takes years to master'],
  ['Light snack', 'Full meal'],
  ['Worth every penny', 'Total scam'],
  ['Funny', 'Cringe'],
  ['Safe topic at dinner', 'Starts a family war'],
  ['Forgettable', 'Iconic'],
  ['Soft', 'Unforgiving'],
  ['Good superpower', 'Cursed superpower'],
  ['Acceptable late', 'Unforgivable late'],
  ['Feels illegal', 'Feels heroic'],
  ['Bad movie', 'Masterpiece'],
];

/** Hot Take controversial statements for instant podcast debates. */
export const HOT_TAKES: string[] = [
  'Breakfast food is the most overrated meal category.',
  'Movies longer than two hours should be illegal.',
  'Cold pizza is better than hot pizza.',
  'Texting “k” is completely fine and people overreact.',
  'Sleeping with socks on is objectively superior.',
  'Going to big stadium concerts is a waste of money.',
  'Most people who love coffee just love milk and sugar.',
  'Reclining your airplane seat is always acceptable.',
  'Dog people are way more annoying than cat people.',
  'Small talk is actually a great social skill.',
  'Fries are better than burgers at almost every fast food place.',
  'Listening to audiobooks does not count as reading.',
  'Group trips with more than four people never work.',
  'Voice notes longer than 30 seconds are disrespectful.',
  'The book is almost never better than the movie.',
  'Sparkling water tastes like static and sadness.',
  'Watching shows at 1.5x speed is completely valid.',
  'Hosting guests at your house is worse than going out.',
  'Being five minutes early is worse than being five minutes late.',
  'Cereal is soup.',
];

/** 8-seed knockout brackets for Bracket mode. */
export const BRACKETS: { title: string; items: string[] }[] = [
  { title: 'Best Fast Food Fries', items: ['McDonald’s', 'Chick-fil-A', 'Five Guys', 'Popeyes', 'Arby’s Curly', 'Wendy’s', 'Shake Shack', 'In-N-Out'] },
  { title: 'Greatest TV Show', items: ['Breaking Bad', 'The Sopranos', 'Game of Thrones', 'The Office', 'Succession', 'Stranger Things', 'Avatar: TLA', 'Attack on Titan'] },
  { title: 'Best Superpower', items: ['Teleportation', 'Time Travel', 'Invisibility', 'Flight', 'Mind Reading', 'Super Speed', 'Healing', 'Stop Time'] },
  { title: 'Best Pixar Movie', items: ['Toy Story', 'The Incredibles', 'Ratatouille', 'Finding Nemo', 'Up', 'Monsters, Inc.', 'WALL-E', 'Coco'] },
  { title: 'Worst Minor Inconvenience', items: ['Slow Wi-Fi', 'Stubbed Toe', 'Wet Socks', 'Phone at 1%', 'Biting Your Cheek', 'Traffic Jam', 'Tangled Earbuds', 'Forgot Charger'] },
  { title: 'Best Fast Food Chain', items: ['Chick-fil-A', 'In-N-Out', 'Chipotle', 'McDonald’s', 'Taco Bell', 'Popeyes', 'Raising Cane’s', 'Wingstop'] },
  { title: 'Best Dessert', items: ['Cheesecake', 'Warm Brownie', 'Ice Cream', 'Tiramisu', 'Churros', 'Apple Pie', 'Baklava', 'Chocolate Chip Cookie'] },
  { title: 'Greatest Video Game', items: ['Minecraft', 'GTA V', 'Zelda: BOTW', 'Elden Ring', 'Red Dead 2', 'Super Mario 64', 'Halo 3', 'The Last of Us'] },
];
