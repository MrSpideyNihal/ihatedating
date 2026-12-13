// Random anonymous nicknames. Nothing about the person goes into them.
const ADJ = ['Spicy', 'Petty', 'Chaotic', 'Sleepy', 'Salty', 'Dramatic', 'Moody', 'Sassy', 'Grumpy', 'Lowkey',
  'Extra', 'Savage', 'Clingy', 'Ghosting', 'Bitter', 'Overthinking', 'Nosy', 'Fiery', 'Snarky', 'Cranky'];
const NOUN = ['Samosa', 'Paneer', 'Mango', 'Biryani', 'Jalebi', 'Chai', 'Pakora', 'Laddoo', 'Momo', 'Dosa',
  'Vada Pav', 'Kulfi', 'Pickle', 'Rasgulla', 'Naan', 'Lassi', 'Bhindi', 'Chutney', 'Papad', 'Rajma'];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const randomNick = () => `${pick(ADJ)} ${pick(NOUN)}`;
