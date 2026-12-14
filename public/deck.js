// The pool of hot takes. Each person swipes PER_PERSON of them: DAILY_SHARED
// picked by the date (the same for everyone that day, so people online together
// always have something to compare) plus the rest at random.
// Answers travel as one letter per card in the pool: L love, H hate, S skipped,
// - not shown. The order matters. Add new cards at the END only, then bump
// DECK_VERSION here and in match/index.js and set DECK_SIZE there to the new length.
// Cards marked `in` only make sense in India, so only people in India get them.
export const DECK_VERSION = '3';
export const PER_PERSON = 10;
export const DAILY_SHARED = 6;

export const DECK = [
  { e: '🍍', t: 'Pineapple on pizza', s: 'Sweet, juicy, controversial.' },
  { e: '🌅', t: 'Waking up at 6 AM', s: 'Sunrise people vs everyone else.' },
  { e: '🐈', t: 'Cats over dogs', s: 'Pick a side. No "both".' },
  { e: '🏋️', t: 'The gym', s: 'Leg day, every day?' },
  { e: '👻', t: 'Horror movies', s: 'Lights off, volume up.' },
  { e: '📱', t: 'Texting first', s: 'Double texting included.' },
  { e: '🎙️', t: 'Voice notes', s: 'Four minutes. No transcript.' },
  { e: '🏏', t: 'Watching cricket', s: 'Last-over tension, all day.', in: 1 },
  { e: '🌶️', t: 'Extra spicy food', s: 'Tears are part of the meal.' },
  { e: '☕', t: 'Chai over coffee', s: 'Cutting chai supremacy.', in: 1 },
  { e: '🏔️', t: 'Mountains over beaches', s: 'Cold hills vs warm sand.' },
  { e: '✨', t: 'Astrology', s: '"Typical Scorpio behaviour."' },
  { e: '🧾', t: 'Splitting the bill', s: 'Down to the last coin.' },
  { e: '💃', t: 'Dancing at weddings', s: 'First on the floor, last off.' },
  { e: '🌙', t: 'Late-night drives', s: 'Old songs, empty roads.' },
  { e: '📲', t: 'Doomscrolling reels', s: '"Just one more" at 3 AM.' },
  { e: '🎉', t: 'Big parties', s: 'Loud music, louder people.' },
  { e: '💬', t: 'Replying with "k"', s: 'Efficient. Or evil.' },
  { e: '🥟', t: 'Momos with mayo', s: 'Red chutney purists, look away.', in: 1 },
  { e: '🧪', t: 'Test cricket', s: 'Five days. Maybe a draw.', in: 1 },
  { e: '📞', t: 'Phone calls', s: 'Ringing with no warning text.' },
  { e: '🚿', t: 'Cold showers', s: 'Even in December.' },
  { e: '🌧️', t: 'Rainy days', s: 'Hot snacks and wet socks.' },
  { e: '🎤', t: 'Karaoke', s: 'Off-key and proud.' },
  { e: '🎮', t: 'Mobile games', s: '"Last match, I promise."' },
  { e: '🍿', t: 'Spoilers', s: 'Knowing the ending first.' },
  { e: '🚗', t: 'Road trips', s: 'Snack stops every hour.' },
  { e: '🍵', t: 'Green tea', s: 'Healthy. Tastes like grass.' },
  { e: '🛏️', t: 'Making your bed', s: 'Every single morning.' },
  { e: '🎞️', t: 'Bollywood remakes', s: 'Same song, new beat drop.', in: 1 },
  { e: '💺', t: 'Reclining your plane seat', s: 'Every inch counts.' },
  { e: '🍅', t: 'Ketchup on everything', s: 'Yes, even on eggs.' },
  { e: '🌿', t: 'Coriander', s: 'Fresh, or tastes like soap?' },
  { e: '📺', t: 'Reality TV', s: 'Pure trash. Pure joy.' },
  { e: '🏠', t: 'Working from home', s: 'Pyjamas until 5 PM.' },
  { e: '💬', t: 'Subtitles always on', s: 'Even in your own language.' },
  { e: '😴', t: 'Afternoon naps', s: '20 minutes or 3 hours.' },
  { e: '🧦', t: 'Socks with sandals', s: 'Comfort over everything.' },
  { e: '📬', t: '999+ unread notifications', s: 'Inbox zero is a myth.' },
  { e: '🎆', t: 'New Year resolutions', s: 'Dead by January 3rd.' },
  { e: '🍫', t: 'Dark chocolate', s: 'Bitter is better?' },
  { e: '🧊', t: 'Ice in every drink', s: 'Even in winter.' },
];
