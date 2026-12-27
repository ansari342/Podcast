/**
 * Signature host colors (from show-and-hosts.md) with clean deterministic fallbacks for guests/testers.
 * Used for subtle accents: avatar badges, scoreboard dots, lock-in chips, and active-turn rings.
 */
const NAMED_COLORS: [RegExp, string][] = [
  [/ahsan/i, '#FFD60A'],
  [/ahmad|ahmed/i, '#35C2F2'],
  [/omar|ilyas|elias/i, '#FF5D8F'],
];

const FALLBACK_PALETTE = ['#FFD60A', '#35C2F2', '#FF5D8F', '#A78BFA', '#34D399', '#FB923C'];

export function hostColor(name?: string, identity?: string): string {
  const n = (name ?? '').trim();
  for (const [re, color] of NAMED_COLORS) if (re.test(n)) return color;
  const key = identity || n || 'guest';
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length];
}
