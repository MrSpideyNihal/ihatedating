// Sponsors shown in the "Sponsored by" panel. Add one object per paying sponsor;
// any slots left over show as "Your brand here".
//
//   { name: 'Acme', tagline: 'Rockets for coyotes', url: 'https://acme.example',
//     logo: '/sponsors/acme.png',   // optional, square image placed in public/sponsors/
//     badge: 'New' }                // optional small label
//
// Only list brands that have actually agreed to sponsor the site.

export const SPONSORS = [
  { name: 'uncensored.com', tagline: 'Uncensored AI: chat, images, voice and characters. Try free.', url: 'https://uncensored.com/?utm_source=ihatedating',
    logo: '/sponsors/uncensored.png', badge: 'Ad' },
  { name: 'Zendalona', tagline: 'Free, open-source accessibility tech for the visually impaired.', url: 'https://zendalona.com/?utm_source=ihatedating',
    logo: '/sponsors/zendalona.png', badge: 'Ad' },
];

export const SLOTS = 3;                              // sponsor tiles shown, filled or open
export const CONTACT_URL = 'https://x.com/Nihal_rodge';
