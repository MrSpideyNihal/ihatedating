// Random anonymous nicknames. Nothing about the person goes into them. People in India
// get desi food names; everyone else gets food names known everywhere.
const ADJ = ['Spicy', 'Petty', 'Chaotic', 'Sleepy', 'Salty', 'Dramatic', 'Moody', 'Sassy', 'Grumpy', 'Lowkey',
  'Extra', 'Savage', 'Clingy', 'Ghosting', 'Bitter', 'Overthinking', 'Nosy', 'Fiery', 'Snarky', 'Cranky'];
const NOUN_INDIA = ['Samosa', 'Paneer', 'Mango', 'Biryani', 'Jalebi', 'Chai', 'Pakora', 'Laddoo', 'Momo', 'Dosa',
  'Vada Pav', 'Kulfi', 'Pickle', 'Rasgulla', 'Naan', 'Lassi', 'Bhindi', 'Chutney', 'Papad', 'Rajma'];
const NOUN_GLOBAL = ['Taco', 'Waffle', 'Pretzel', 'Croissant', 'Burrito', 'Pancake', 'Bagel', 'Nacho', 'Donut', 'Muffin',
  'Noodle', 'Dumpling', 'Meatball', 'Cupcake', 'Popcorn', 'Avocado', 'Sushi', 'Pizza', 'Toast', 'Pudding'];

let inIndia = false;
try { inIndia = /^Asia\/(Kolkata|Calcutta)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch {}
const NOUN = inIndia ? NOUN_INDIA : NOUN_GLOBAL;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const randomNick = () => `${pick(ADJ)} ${pick(NOUN)}`;

// A saved desi name on a visitor outside India gets swapped once for a global one.
const DESI_ONLY = NOUN_INDIA.filter((n) => !NOUN_GLOBAL.includes(n) && n !== 'Mango' && n !== 'Pickle');
export const fitsRegion = (name) => inIndia || !DESI_ONLY.some((n) => name.endsWith(` ${n}`));
