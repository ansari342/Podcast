/**
 * Are You Smarter Than a 5th Grader? (G26) question bank. Each question is at a US grade level (1–5) in a subject;
 * a board is 10 questions, two per grade, and a correct answer earns as many points as its grade.
 * `alt` lists other answers that count as right (checked loosely; anyone can flip a mark after the reveal).
 */
import { norm } from './fastMoney';

export type Q5 = { grade: 1 | 2 | 3 | 4 | 5; subject: string; q: string; a: string; alt?: string[] };

const Q = (grade: Q5['grade'], subject: string, q: string, a: string, alt?: string[]): Q5 => ({ grade, subject, q, a, alt });

export const FIFTH_GRADE: Q5[] = [
  // 1st grade
  Q(1, 'Math', 'How many sides does a hexagon have?', '6', ['six']),
  Q(1, 'Math', 'What is 9 + 8?', '17', ['seventeen']),
  Q(1, 'Math', 'How many minutes are in an hour?', '60', ['sixty']),
  Q(1, 'Science', 'What do caterpillars turn into?', 'Butterflies (or moths)', ['butterfly', 'butterflies', 'moth', 'moths']),
  Q(1, 'Science', 'What is the closest star to Earth?', 'The Sun', ['sun']),
  Q(1, 'Spelling', 'Spell the plural of “mouse.”', 'M-I-C-E', ['mice']),
  Q(1, 'Animals', 'What is a baby kangaroo called?', 'A joey', ['joey']),
  Q(1, 'Animals', 'How many legs does a spider have?', '8', ['eight']),
  Q(1, 'Social Studies', 'What are the colors of the US flag?', 'Red, white and blue', ['red white blue', 'red white and blue', 'red blue white']),
  Q(1, 'Calendar', 'Which month has the fewest days?', 'February', ['feb']),
  Q(1, 'Grammar', 'What is the opposite of “ancient”?', 'Modern (or new)', ['modern', 'new', 'young']),
  // 2nd grade
  Q(2, 'Math', 'What is 7 × 8?', '56', ['fifty six', 'fifty-six']),
  Q(2, 'Math', 'How many quarters make $3?', '12', ['twelve']),
  Q(2, 'Math', 'How many sides does an octagon have?', '8', ['eight']),
  Q(2, 'Science', 'What gas do plants take in from the air?', 'Carbon dioxide', ['co2', 'carbon dioxide']),
  Q(2, 'Science', 'What is frozen water called?', 'Ice', ['ice']),
  Q(2, 'Grammar', 'What part of speech is the word “quickly”?', 'Adverb', ['adverb']),
  Q(2, 'Grammar', 'What is the past tense of “swim”?', 'Swam', ['swam']),
  Q(2, 'Geography', 'What is the largest ocean on Earth?', 'The Pacific', ['pacific', 'pacific ocean']),
  Q(2, 'Animals', 'What is a group of wolves called?', 'A pack', ['pack']),
  Q(2, 'Social Studies', 'Who was the first President of the United States?', 'George Washington', ['washington', 'george washington']),
  Q(2, 'Music', 'How many lines are on a musical staff?', '5', ['five']),
  // 3rd grade
  Q(3, 'Math', 'What is 144 ÷ 12?', '12', ['twelve']),
  Q(3, 'Math', 'What is the perimeter of a square with 7-inch sides?', '28 inches', ['28', 'twenty eight', 'twenty-eight']),
  Q(3, 'Math', 'How many inches are in a yard?', '36', ['thirty six', 'thirty-six']),
  Q(3, 'Science', 'What planet is known as the Red Planet?', 'Mars', ['mars']),
  Q(3, 'Science', 'What force pulls objects toward Earth?', 'Gravity', ['gravity']),
  Q(3, 'Science', 'What are the three states of matter?', 'Solid, liquid, gas', ['solid liquid gas', 'solid liquid and gas', 'solid gas liquid', 'liquid solid gas']),
  Q(3, 'Geography', 'What is the capital of Canada?', 'Ottawa', ['ottawa']),
  Q(3, 'Geography', 'On which continent is Egypt?', 'Africa', ['africa']),
  Q(3, 'Grammar', 'What punctuation mark ends a question?', 'A question mark', ['question mark', '?']),
  Q(3, 'Spelling', 'Spell “necessary.”', 'N-E-C-E-S-S-A-R-Y', ['necessary']),
  Q(3, 'Animals', 'Is a whale a fish or a mammal?', 'A mammal', ['mammal']),
  // 4th grade
  Q(4, 'Math', 'What is 3/4 written as a decimal?', '0.75', ['.75', '0.75', 'point seven five']),
  Q(4, 'Math', 'What is the next prime number after 7?', '11', ['eleven']),
  Q(4, 'Math', 'How many degrees is a right angle?', '90', ['ninety', '90 degrees']),
  Q(4, 'Science', 'What is the hardest natural substance?', 'Diamond', ['diamond', 'diamonds']),
  Q(4, 'Science', 'What part of the plant makes food using sunlight?', 'The leaf', ['leaf', 'leaves']),
  Q(4, 'Science', 'Which planet is closest to the Sun?', 'Mercury', ['mercury']),
  Q(4, 'US History', 'In what year was the Declaration of Independence signed?', '1776', ['seventeen seventy six']),
  Q(4, 'Geography', 'What is the longest river in South America?', 'The Amazon', ['amazon', 'amazon river']),
  Q(4, 'Geography', 'Which US state is the largest by area?', 'Alaska', ['alaska']),
  Q(4, 'Grammar', 'What do you call a word that means the same as another word?', 'A synonym', ['synonym']),
  Q(4, 'Vocabulary', 'What is a word that sounds the same as another but has a different meaning, like “pair” and “pear”?', 'A homophone', ['homophone', 'homonym']),
  // 5th grade
  Q(5, 'Math', 'What is 15% of 200?', '30', ['thirty']),
  Q(5, 'Math', 'What is the volume of a cube with 3-inch sides, in cubic inches?', '27', ['twenty seven', 'twenty-seven']),
  Q(5, 'Math', 'What is the Roman numeral for 50?', 'L', ['l']),
  Q(5, 'Math', 'What is 2 to the 5th power?', '32', ['thirty two', 'thirty-two']),
  Q(5, 'Science', 'What is the chemical symbol for gold?', 'Au', ['au']),
  Q(5, 'Science', 'What organ pumps blood through the body?', 'The heart', ['heart']),
  Q(5, 'Science', 'What is the largest planet in our solar system?', 'Jupiter', ['jupiter']),
  Q(5, 'US History', 'Who wrote most of the Declaration of Independence?', 'Thomas Jefferson', ['jefferson', 'thomas jefferson']),
  Q(5, 'US History', 'How many original colonies were there?', '13', ['thirteen']),
  Q(5, 'Civics', 'How many US senators does each state have?', '2', ['two']),
  Q(5, 'Geography', 'What is the capital of Australia?', 'Canberra', ['canberra']),
  Q(5, 'World History', 'Which ancient civilization built Machu Picchu?', 'The Inca', ['inca', 'incas', 'incan']),
  Q(5, 'Grammar', 'In “The dog chased the ball,” what is the subject?', 'The dog', ['dog']),
];

/** A fresh board: two questions per grade, avoiding repeating a subject within a grade when possible. */
export function newBoard(rand = Math.random): Q5[] {
  const out: Q5[] = [];
  for (const g of [1, 2, 3, 4, 5] as const) {
    const pool = FIFTH_GRADE.filter((q) => q.grade === g).sort(() => rand() - 0.5);
    const first = pool[0]; const second = pool.find((q) => q !== first && q.subject !== first.subject) ?? pool[1];
    out.push(first, second);
  }
  return out;
}

/** Loose check: right if the guess has every word of the answer (any order, e.g. “gas, solid, liquid”) or of an
 *  alternative, or is one letter off a longer single-word answer (“Missisippi”). */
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
