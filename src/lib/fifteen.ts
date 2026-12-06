/**
 * "$15" (G28): you have $15 to pull something off. Each goal has 5 categories; every category has 5 items priced
 * $1 to $5 (better items cost more). Pick one item from each category without going over $15. With two players the
 * table is shared: once an item is picked it's gone, and the other player picks from what's left.
 */
export const BUDGET15 = 15;
export type Category15 = { name: string; items: string[] }; // items[i] costs $(i + 1)
export type Goal15 = { goal: string; cats: Category15[] };

const G = (goal: string, cats: [string, string[]][]): Goal15 => ({ goal, cats: cats.map(([name, items]) => ({ name, items })) });

export const GOALS15: Goal15[] = [
  G('Survive a zombie apocalypse', [
    ['Weapon', ['Rolling pin', 'Baseball bat', 'Crossbow', 'Katana', 'Flamethrower']],
    ['Hideout', ['Your car', 'A Walmart', 'Your mom’s basement', 'An empty prison', 'Underground bunker']],
    ['Partner', ['Your little cousin', 'Your ex', 'A nurse', 'A mechanic', 'A Navy SEAL']],
    ['Ride', ['Scooter', 'Minivan', 'Dirt bike', 'Lifted pickup', 'A tank']],
    ['Supplies', ['Bag of chips', 'Box of batteries', 'Month of canned food', 'Full med kit', 'A working farm']],
  ]),
  G('Win over your date', [
    ['Place', ['Gas station', 'Chipotle', 'Bowling alley', 'Rooftop restaurant', 'Private island dinner']],
    ['Outfit', ['Gym clothes', 'Hoodie and jeans', 'Crisp button-up', 'Tailored suit', 'Head-to-toe designer']],
    ['Ride', ['City bus', 'Your mom’s car', 'Uber Comfort', 'Your own sports car', 'Limo']],
    ['Gift', ['Pack of gum', 'Single rose', 'Box of chocolates', 'Concert tickets', 'A puppy']],
    ['Backup', ['Nobody', 'Your little brother', 'Your funniest friend', 'A live violinist', 'A famous singer']],
  ]),
  G('Throw the best house party', [
    ['Music', ['Phone speaker', 'Bluetooth speaker', 'Friend on aux', 'A real DJ', 'Live band']],
    ['Food', ['Chips', 'Pizza', 'Wings', 'Taco truck', 'Private chef']],
    ['Venue', ['Your apartment', 'Backyard', 'Rented hall', 'Beach house', 'A mansion']],
    ['Entertainment', ['Deck of cards', 'Beer pong', 'Karaoke machine', 'Bounce castle', 'Fireworks show']],
    ['Surprise guest', ['Your neighbor', 'Your boss', 'A magician', 'A pro athlete', 'A celebrity']],
  ]),
  G('Escape from prison', [
    ['Tool', ['A spoon', 'Bedsheet rope', 'Smuggled phone', 'Guard’s keys', 'Helicopter pickup']],
    ['Partner', ['Your cellmate', 'The quiet guy', 'A tunnel digger', 'A hacker', 'An inside guard']],
    ['Disguise', ['Fake mustache', 'Laundry cart', 'Priest outfit', 'Guard uniform', 'Perfect face mask']],
    ['Getaway', ['On foot', 'Stolen bike', 'Your cousin’s car', 'Speedboat', 'Private jet']],
    ['Hideout', ['Your mom’s house', 'Cheap motel', 'Cabin in the woods', 'Another country', 'Secret bunker']],
  ]),
  G('Survive a week on a desert island', [
    ['Shelter', ['Palm leaves', 'Tarp', 'Tent', 'Treehouse', 'Beach villa']],
    ['Tool', ['Rock', 'Pocket knife', 'Machete', 'Fishing gear', 'Full toolbox']],
    ['Food', ['Coconuts', 'Bag of rice', 'Fishing net', 'Crate of MREs', 'A private chef']],
    ['Companion', ['A volleyball', 'Your loudest friend', 'A dog', 'A survival expert', 'A doctor']],
    ['Way out', ['Message in a bottle', 'Flare gun', 'Raft kit', 'Satellite phone', 'Yacht on standby']],
  ]),
  G('Start a business that makes a million', [
    ['Product', ['Lemonade', 'T-shirts', 'Phone cases', 'An app', 'Energy drink brand']],
    ['Co-founder', ['Your little brother', 'Your best friend', 'Marketing guru', 'Genius coder', 'A billionaire']],
    ['Location', ['Your garage', 'Mall kiosk', 'Strip mall shop', 'Downtown office', 'Times Square store']],
    ['Marketing', ['Flyers', 'Instagram page', 'Billboard', 'TV ad', 'Celebrity ambassador']],
    ['Funding', ['Piggy bank', 'Loan from mom', 'Bank loan', 'Angel investor', 'Big VC round']],
  ]),
  G('Win a street fight', [
    ['Weapon', ['Pool noodle', 'Frying pan', 'Nunchucks', 'Sword', 'Taser']],
    ['Backup', ['Your grandma', 'Your gym buddy', 'A bouncer', 'An MMA fighter', 'A gorilla']],
    ['Armor', ['Pillow taped on', 'Hockey gear', 'Motorcycle helmet', 'Knight armor', 'Riot gear']],
    ['Training', ['A YouTube video', 'One karate class', 'Boxing coach', 'Six months of MMA', 'A kung fu master']],
    ['Pre-fight meal', ['Glass of water', 'Protein bar', 'Big steak', 'Energy drink', 'Mom’s home cooking']],
  ]),
  G('Go viral overnight', [
    ['Platform', ['Facebook', 'Snapchat', 'Instagram', 'YouTube', 'TikTok']],
    ['Talent', ['Burping', 'Dancing', 'Comedy skits', 'Singing', 'Magic tricks']],
    ['Collab', ['Your mom', 'Local news anchor', 'Mid-size streamer', 'Famous rapper', 'Biggest creator online']],
    ['Gear', ['Cracked phone', 'Ring light', 'Mirrorless camera', 'Pro editor', 'Full film crew']],
    ['Stunt', ['Eat something spicy', 'Prank your friend', 'Skydive', 'Swim with sharks', 'Buy a house live']],
  ]),
];

/** Cheapest item still on the table in a category, or Infinity if it's empty. */
export const cheapest = (cat: Category15, taken: (item: string) => boolean) => {
  const i = cat.items.findIndex((it) => !taken(it)); return i < 0 ? Infinity : i + 1;
};
