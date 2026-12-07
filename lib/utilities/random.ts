// Random generators on crypto.getRandomValues, without the bias of Math.floor(Math.random() * n).
import { CalcError } from "../calc/engine.ts";

export type Random = () => number;
/** Uniform float in [0, 1) with 53 bits of randomness. */
export const secureRandom: Random = () => {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return (a * 2 ** 21 + (b >>> 11)) / 2 ** 53;
};
export const randomInt = (min: number, max: number, random: Random = secureRandom) => min + Math.floor(random() * (max - min + 1));

function shuffle<T>(items: T[], random: Random = secureRandom) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function randomNumbers(options: { min: number; max: number; count: number; unique: boolean; decimals: number; sort: "none" | "asc" | "desc" }, random: Random = secureRandom) {
  const { min, max, count, decimals } = options;
  if (min > max) throw new CalcError("The minimum is larger than the maximum.");
  if (count < 1 || count > 10000) throw new CalcError("Generate between 1 and 10,000 numbers.");
  const step = 10 ** -decimals, slots = Math.floor((max - min) / step + 1e-9) + 1;
  if (options.unique && count > slots) throw new CalcError(`There are only ${slots.toLocaleString("en-US")} different numbers in that range.`);
  const values: number[] = [];
  if (options.unique && count > slots / 2) {
    // Dense draws: shuffle the whole range instead of retrying.
    values.push(...shuffle(Array.from({ length: slots }, (_, i) => i), random).slice(0, count).map((i) => min + i * step));
  } else {
    const seen = new Set<number>();
    while (values.length < count) {
      const value = min + randomInt(0, slots - 1, random) * step;
      if (options.unique) { if (seen.has(value)) continue; seen.add(value); }
      values.push(value);
    }
  }
  const rounded = values.map((value) => Number(value.toFixed(decimals)));
  if (options.sort === "asc") rounded.sort((a, b) => a - b);
  if (options.sort === "desc") rounded.sort((a, b) => b - a);
  return rounded;
}

/** Dice notation: "2d6", "d20+3", "4d6-1", "3d10 + 1d4". */
export function parseDice(notation: string) {
  const clean = notation.toLowerCase().replace(/\s+/g, "");
  if (!clean) throw new CalcError("Enter dice like 2d6 or d20+3.");
  const terms = clean.match(/[+-]?[^+-]+/g) ?? [];
  const dice: { count: number; sides: number; sign: number }[] = [];
  let modifier = 0;
  for (const term of terms) {
    const sign = term.startsWith("-") ? -1 : 1, body = term.replace(/^[+-]/, "");
    const die = body.match(/^(\d*)d(\d+|%)$/);
    if (die) {
      const count = die[1] ? Number(die[1]) : 1, sides = die[2] === "%" ? 100 : Number(die[2]);
      if (count < 1 || count > 100) throw new CalcError("Roll between 1 and 100 dice at a time.");
      if (sides < 2 || sides > 1000) throw new CalcError("Dice need between 2 and 1,000 sides.");
      dice.push({ count, sides, sign });
    } else if (/^\d+$/.test(body)) modifier += sign * Number(body);
    else throw new CalcError(`“${term}” isn’t dice notation. Try 2d6, d20, or 3d8+2.`);
  }
  if (!dice.length) throw new CalcError("Add at least one die, like 1d6.");
  return { dice, modifier };
}
export function rollDice(notation: string, random: Random = secureRandom) {
  const { dice, modifier } = parseDice(notation);
  const groups = dice.map((d) => ({ ...d, rolls: Array.from({ length: d.count }, () => randomInt(1, d.sides, random)) }));
  const total = groups.reduce((sum, g) => sum + g.sign * g.rolls.reduce((a, b) => a + b, 0), 0) + modifier;
  const min = dice.reduce((s, d) => s + (d.sign > 0 ? d.count : -d.count * d.sides), 0) + modifier;
  const max = dice.reduce((s, d) => s + (d.sign > 0 ? d.count * d.sides : -d.count), 0) + modifier;
  return { groups, modifier, total, min, max };
}

export function pickItems(items: string[], count: number, random: Random = secureRandom) {
  if (!items.length) throw new CalcError("Add at least one item to pick from.");
  if (count > items.length) throw new CalcError(`There are only ${items.length} items.`);
  return shuffle(items, random).slice(0, count);
}

/** Splits names into teams as evenly as possible. */
export function makeTeams(items: string[], teams: number, random: Random = secureRandom) {
  if (teams < 2 || teams > items.length) throw new CalcError(`Make between 2 and ${Math.max(2, items.length)} teams.`);
  const out: string[][] = Array.from({ length: teams }, () => []);
  shuffle(items, random).forEach((item, index) => out[index % teams].push(item));
  return out;
}

// --- Colors ---

export function hslToHex(h: number, s: number, l: number) {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, "0");
  return `#${f(0)}${f(8)}${f(4)}`;
}
export function randomColor(mode: "any" | "pastel" | "vivid" | "dark" | "muted", random: Random = secureRandom) {
  const h = random() * 360;
  const [s, l] = mode === "pastel" ? [55 + random() * 30, 78 + random() * 10] : mode === "vivid" ? [80 + random() * 20, 45 + random() * 10]
    : mode === "dark" ? [40 + random() * 40, 15 + random() * 15] : mode === "muted" ? [15 + random() * 25, 40 + random() * 30] : [random() * 100, 15 + random() * 75];
  return hslToHex(h, s, l);
}

// --- Names ---

const firstNames = {
  female: "Olivia Emma Amara Sofia Mei Aisha Priya Yuki Zara Chloe Lucia Fatima Ingrid Nia Elena Hana Leila Maya Ana Grace Isabela Noor Sakura Ava Lina Esra Camila Ayesha Freya Mariam Ji-woo Adaeze Ximena Sienna Kavya Thandi Aroha Elif Sara Imani".split(" "),
  male: "Liam Noah Mateo Hiro Arjun Omar Kwame Lucas Wei Ethan Diego Malik Sven Ravi Kofi Luca Yusuf Daniel Jonas Tariq Kenji Rafael Amir Leo Chidi Ivan Felix Sami Dev Min-jun Tomás Emeka Nikolai Alejandro Rohan Tane Aryan Hassan Elias Mason".split(" "),
};
const lastNames = "Smith Garcia Kim Patel Nguyen Okafor Silva Müller Rossi Tanaka Khan Johnson Martin Ivanova Cohen Haddad Dubois Andersson Mensah Lopez Chen Singh Kowalski Novak Murphy Yilmaz Santos Ali Sato Wilson Brown Rahman Fernandes Nakamura Mbeki Hughes Costa Park Ahmed Jansen".split(" ");
export type NameGender = "any" | "female" | "male";
export function randomNames(count: number, gender: NameGender, withLast: boolean, random: Random = secureRandom) {
  if (count < 1 || count > 500) throw new CalcError("Generate between 1 and 500 names.");
  return Array.from({ length: count }, () => {
    const pool = gender === "any" ? (random() < 0.5 ? firstNames.female : firstNames.male) : firstNames[gender];
    const first = pool[Math.floor(random() * pool.length)];
    return withLast ? `${first} ${lastNames[Math.floor(random() * lastNames.length)]}` : first;
  });
}
