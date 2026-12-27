/**
 * Are You Smarter Than a 5th Grader? (G26)
 * Real 1st–5th grade curriculum questions that actually trip up adults on camera.
 */
import { norm } from './fastMoney';

export type Q5 = { grade: 1 | 2 | 3 | 4 | 5; subject: string; q: string; a: string; alt?: string[] };

const Q = (grade: Q5['grade'], subject: string, q: string, a: string, alt?: string[]): Q5 => ({ grade, subject, q, a, alt });

export const FIFTH_GRADE: Q5[] = [
  // 1st grade (surprisingly tricky basics)
  Q(1, 'Animals', 'What is a baby goat called?', 'A kid', ['kid']),
  Q(1, 'Animals', 'What is a baby swan called?', 'A cygnet', ['cygnet']),
  Q(1, 'Science', 'What do you call an animal that eats both plants and meat?', 'An omnivore', ['omnivore']),
  Q(1, 'Grammar', 'How many syllables are in the word “hippopotamus”?', '5', ['five']),
  Q(1, 'Math', 'How many edges does a cube have?', '12', ['twelve']),
  Q(1, 'Calendar', 'How many months in a year have exactly 30 days?', '4', ['four']),
  Q(1, 'Science', 'How many legs does a lobster have?', '10', ['ten']),
  Q(1, 'Geography', 'Which direction does the Sun rise from?', 'East', ['east']),
  Q(1, 'Spelling', 'Spell the plural of “cactus” (either accepted form).', 'Cacti (or cactuses)', ['cacti', 'cactuses']),
  Q(1, 'Math', 'What is the only even prime number?', '2', ['two']),

  // 2nd grade
  Q(2, 'Animals', 'What is a group of crows called?', 'A murder', ['murder']),
  Q(2, 'Science', 'What is the only mammal capable of true sustained flight?', 'A bat', ['bat', 'bats']),
  Q(2, 'Math', 'How many pints are in a US gallon?', '8', ['eight']),
  Q(2, 'Geography', 'Which continent has the most countries?', 'Africa', ['africa']),
  Q(2, 'Grammar', 'What is the past participle of “drink” (I have ___)?', 'Drunk', ['drunk']),
  Q(2, 'Science', 'What part of a plant absorbs water from the soil?', 'The roots', ['root', 'roots']),
  Q(2, 'Music', 'How many black keys are on a standard 88-key piano?', '36', ['thirty six', 'thirty-six']),
  Q(2, 'Math', 'How many degrees are in the interior angles of a triangle?', '180', ['180 degrees']),
  Q(2, 'Social Studies', 'Who was the second President of the United States?', 'John Adams', ['adams', 'john adams']),
  Q(2, 'Animals', 'How many hearts does an earthworm have (pairs or total)?', '5 (five aortic arches)', ['5', 'five', '10']),

  // 3rd grade
  Q(3, 'Geography', 'What is the largest desert on Earth?', 'Antarctica', ['antarctica', 'antarctic']),
  Q(3, 'Science', 'Which blood type is known as the universal red-cell donor?', 'O negative', ['o negative', 'o-', 'o neg', 'o']),
  Q(3, 'Math', 'What is 13 × 14?', '182', ['182']),
  Q(3, 'Grammar', 'In “She gave him the book,” what is the indirect object?', 'Him', ['him']),
  Q(3, 'Science', 'Which planet in our solar system rotates on its side?', 'Uranus', ['uranus']),
  Q(3, 'Geography', 'What is the capital of Brazil?', 'Brasília', ['brasilia']),
  Q(3, 'US History', 'Which US state was the last to join the Union in 1959?', 'Hawaii', ['hawaii']),
  Q(3, 'Math', 'What is the area of a triangle with base 10 and height 7?', '35', ['thirty five', 'thirty-five']),
  Q(3, 'Spelling', 'Spell “accommodate.”', 'A-C-C-O-M-M-O-D-A-T-E', ['accommodate']),
  Q(3, 'Science', 'What is the process of a liquid turning into a gas called?', 'Evaporation (or vaporization)', ['evaporation', 'vaporization']),

  // 4th grade
  Q(4, 'Science', 'What is the only metal that is liquid at standard room temperature?', 'Mercury', ['mercury']),
  Q(4, 'Geography', 'Which US state has the longest coastline?', 'Alaska', ['alaska']),
  Q(4, 'Math', 'What is the Roman numeral for 90?', 'XC', ['xc']),
  Q(4, 'Science', 'What is the chemical symbol for potassium?', 'K', ['k']),
  Q(4, 'US History', 'In what year did the Louisiana Purchase take place?', '1803', ['1803']),
  Q(4, 'Geography', 'Through which city does the Prime Meridian pass?', 'Greenwich (London)', ['greenwich', 'london']),
  Q(4, 'Math', 'What is 7/8 written as a decimal?', '0.875', ['.875', '0.875']),
  Q(4, 'Grammar', 'What literary device is “The wind whispered through the trees”?', 'Personification', ['personification']),
  Q(4, 'Science', 'What is the largest internal organ in the human body?', 'The liver', ['liver']),
  Q(4, 'World History', 'Which empire built the Colosseum in Rome?', 'The Roman Empire', ['roman', 'romans', 'roman empire']),

  // 5th grade
  Q(5, 'Science', 'What is the chemical symbol for silver?', 'Ag', ['ag']),
  Q(5, 'Science', 'What is the chemical symbol for tungsten?', 'W', ['w']),
  Q(5, 'Math', 'What is 12% of 250?', '30', ['thirty']),
  Q(5, 'Math', 'What is the sum of the interior angles of a pentagon?', '540 degrees', ['540', '540 degrees']),
  Q(5, 'Geography', 'What is the smallest independent country in the world?', 'Vatican City', ['vatican', 'vatican city']),
  Q(5, 'Geography', 'Which country has the most natural lakes in the world?', 'Canada', ['canada']),
  Q(5, 'US Civics', 'How many voting members are in the US House of Representatives?', '435', ['435']),
  Q(5, 'World History', 'In what year did the Berlin Wall fall?', '1989', ['1989']),
  Q(5, 'Science', 'What is the powerhouse organelle of a eukaryotic cell?', 'Mitochondria', ['mitochondria', 'mitochondrion']),
  Q(5, 'Math', 'What is the square root of 196?', '14', ['fourteen']),
  Q(5, 'Geography', 'What is the capital of Australia?', 'Canberra', ['canberra']),
  Q(5, 'Science', 'How many bones are in the human ear (each ear)?', '3', ['three']),
];

export function newBoard(rand = Math.random): Q5[] {
  const out: Q5[] = [];
  for (const g of [1, 2, 3, 4, 5] as const) {
    const pool = FIFTH_GRADE.filter((q) => q.grade === g).sort(() => rand() - 0.5);
    const first = pool[0]; const second = pool.find((q) => q !== first && q.subject !== first.subject) ?? pool[1];
    out.push(first, second);
  }
  return out;
}

export function isRight(guess: string | undefined | null, q: Q5): boolean {
  const raw = String(guess ?? '').trim(); if (!raw) return false;
  if ([q.a, ...(q.alt ?? [])].some((x) => x.trim().toLowerCase() === raw.toLowerCase())) return true;
  const g = norm(raw); if (!g) return false;
  const gt = g.split(' ');
  const opts = [q.a, ...(q.alt ?? [])].map((x) => norm(x)).filter(Boolean);
  return opts.some((o) => {
    if (g === o || g.replace(/ /g, '') === o.replace(/ /g, '')) return true;
    const ot = o.split(' ');
    if (ot.every((w) => gt.includes(w)) && gt.length <= ot.length + 2) return true;
    return ot.length === 1 && o.length >= 6 && gt.some((w) => near(w, o));
  });
}
const near = (a: string, b: string) => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
};
