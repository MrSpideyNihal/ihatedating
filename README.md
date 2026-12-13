# I Hate Dating 💔

**Live: https://ihatedating.app**

Swipe love or hate on 10 hot takes, then get matched with the stranger online right now who
disagrees with you the most. Then you chat. Then you argue.

No login. No accounts. Chats are relayed in memory only and never stored.

## How it works
- **Deck:** 10 cards from a pool of 42. Four are shared by everyone that day (so any two people
  have something to compare), six are random. India-only cards only go to people in India.
- **Matching:** one Cloudflare Durable Object holds every open WebSocket and pairs you with the
  waiting person whose swipes clash with yours the most.
- **Chat:** messages go browser → Durable Object memory → browser. Nothing is written to storage
  or logged. Links are stripped, messages are rate-limited, and reported users get blocked/kicked.
- **Optional "choose who you meet":** self-reported gender, used only for matching and never
  shown to anyone. Following the four listed accounts gives one free token (7 in 10 odds).
- **Paid match tokens** (Dodo Payments): strict matching with the gender you pick, spent only
  when that match happens, returned if the other person leaves within 30 seconds. The
  matchmaker stores only a random pass code, its token count and the credited payment IDs.
  Payment checks live in `functions/api/token/` and `lib/dodo.js`; the buy button stays hidden
  until the Pages secrets `DODO_API_KEY` and `DODO_PRODUCT_ID` are set.

## Stack
- `public/` static site (plain HTML, CSS and JS modules, no framework, no build step)
- `functions/ws.js` Cloudflare Pages Function that hands `/ws` WebSockets to the matchmaker
- `match/` Worker hosting the `Matchmaker` Durable Object (SQLite class, WebSocket hibernation,
  all state lives on the sockets)

## Run it locally (two terminals)
    npm install
    npx wrangler dev -c match/wrangler.toml --port 8790
    npx wrangler pages dev --port 8791

Then open http://127.0.0.1:8791 in two tabs and swipe in both.

## Deploy
    npx wrangler deploy -c match/wrangler.toml        # matchmaker (only when match/ changes)
    npx wrangler pages deploy --branch main           # site

## Changing the deck
Answers travel as one letter per card. Add new cards at the END of `public/deck.js` only, then
bump `DECK_VERSION` there and in `match/index.js`, and set `DECK_SIZE` to the new count.

## Made by
[@Nihal_rodge](https://x.com/Nihal_rodge) · [Buy me a coffee](https://buymeacoffee.com/nihalrodge)
