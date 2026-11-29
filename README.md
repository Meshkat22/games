# Meshkat's Gaming World

A browser gaming platform: fourteen playable games behind one shared shell, with accounts,
friends, groups, chat, notifications and global leaderboards. The front end is a set of plain
static files; the state, identity and social features live in Supabase.

**Play:** https://meshkat22.github.io/games/

---

## What's in it

- **14 games** — three WebGL titles built on Three.js, eleven 2D Canvas titles, all original code
  with procedurally drawn art. No image, sprite, font or audio assets anywhere in the repository.
- **No build step** — no bundler, no framework, no `node_modules`. A game is one HTML file plus
  three small shared modules.
- **Accounts** — e-mail and password sign-up, sessions stored as a JWT, profile with avatar.
- **Social** — friend requests by invite link, groups with owner/member roles, direct messages,
  group chat, notification badge, realtime delivery with a polling fallback.
- **Leaderboards** — a global top 100 per game, best score per player, plus shareable challenge
  links that carry a friend's score.
- **Responsive rendering** — one logical canvas mapped to a device-pixel-ratio-aware backing
  store, so 2D games are sharp on a phone and on a 2K monitor.
- **A security model that assumes the client is hostile** — see below.

## Games

| Game | File | Engine | Genre |
|---|---|---|---|
| Meshkat Runner 3D | `runner3d.html` | Three.js | Endless runner |
| Moto 3D | `moto3d.html` | Three.js | Racing |
| Archery | `archery.html` | Three.js | Physics sport |
| Flappy Dragon | `flappy.html` | Canvas 2D | Arcade |
| Neon Stack | `stack.html` | Canvas 2D | Arcade |
| Shadow Duel | `shadowduel.html` | Canvas 2D | Fighting |
| Cave Explorer | `cave.html` | Canvas 2D | Roguelike |
| Void Blaster | `blaster.html` | Canvas 2D | Shmup |
| Zombie Outbreak | `zombie.html` | Canvas 2D | Survival |
| Sky Racer | `racer.html` | Canvas 2D | Racing |
| Candy Rush | `candy.html` | Canvas 2D | Match-3 |
| Simple War | `simplewar.html` | Canvas 2D | Strategy |
| Chess | `chess.html` | Canvas 2D | Board (minimax + alpha-beta) |
| Checkers | `checkers.html` | Canvas 2D | Board (alpha-beta) |

## Architecture

```
browser
  index.html ............ catalogue, global top 100
  <game>.html ........... one file per game
  config.js ............. public API endpoint and publishable key
  cloud.js .............. Supabase client: auth, profiles, friends, groups,
                          chat, notifications, leaderboards
  hive.js ............... shared shell: canvas sizing, leaderboard panel,
                          challenge links, collapsed menu
        |
        | HTTPS — REST, RPC and WebSocket
        v
Supabase
  Postgres + RLS ........ profiles, friendships, groups, group_members,
                          dm_messages, group_messages, scores, run_sessions,
                          pro_orders, support_messages
  Auth .................. e-mail + password, JWT
  Realtime .............. row changes on messages and friend requests
```

The browser is the whole front end. It calls the database API directly; there is no server of
our own in the request path.

### Rendering model

2D games draw into a fixed 400 × 600 logical space. The shared shell sizes the canvas backing
store to `displaySize × devicePixelRatio`, capped, and maps the logical space onto it. Game code
never touches `canvas.width` or `canvas.height`, so a game written once stays sharp at any
window size. The three WebGL pages opt out and let Three.js own their canvas.

## Backend

`supabase-schema.sql` is a single idempotent migration — fifteen sections covering tables,
indexes, row-level security, grants, security-definer functions, the realtime publication and a
support inbox. The main tables:

| Table | Purpose |
|---|---|
| `profiles` | one row per account: username, avatar, invite code, PRO flag |
| `friendships` | requester/addressee pairs with pending/accepted status |
| `groups`, `group_members` | group with an owner and member roles |
| `dm_messages`, `group_messages` | chat history |
| `scores` | leaderboard entries, written only through an RPC |
| `run_sessions` | server-timed play sessions used to validate scores |
| `game_limits` | per-game plausibility limits for those scores |
| `support_messages` | contact form and feedback inbox |

## Security model

- The browser only ever receives the **publishable** key. Every table has row-level security, so
  that key grants nothing beyond what the signed-in user's JWT allows.
- **Column-level grants** on `profiles`: a player may change only `username` and `avatar`. A
  table-wide update grant would let anyone set the PRO flag or rewrite their own invite code.
- **No direct writes to `scores`.** A score is accepted only through `submit_score()`, which
  requires a `run_session` the server opened when the game page loaded. Elapsed time is measured
  in Postgres, so a client cannot claim a duration, and the score must fit a per-game
  points-per-second ceiling, a per-session budget and a daily account cap.
- **Owner-only data** is scoped to an auth uid held in a schema no client can reach, rather than
  to a claim in the JWT.
- **Support inbox inserts** are column-limited and stamped server-side by a trigger, so a sender
  cannot forge the author, pre-set a reply or write an oversized payload.
- Administrative functions such as `grant_pro()` are revoked from `public`, `anon` and
  `authenticated`.

Anonymous requests are rejected on every table; all reads and writes go through RLS or a
security-definer function.

## Running locally

The site is static, so any file server works:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080/index.html`. Opening the files directly from disk will not work —
ES modules and the WebGL import map both require an HTTP origin.

## Tech stack

- Vanilla JavaScript (ES modules), HTML, CSS — no framework, no build tooling
- Three.js r0.185.1 via import map, the only external dependency
- Canvas 2D with a custom high-DPI scaling layer
- Web Audio for sound effects, generated at runtime
- Supabase: Postgres, row-level security, Auth, Realtime, RPC
- GitHub Pages for hosting

## Layout

```
index.html            catalogue and global leaderboard
<game>.html           one per game (14)
config.js             API endpoint and publishable key
cloud.js              auth, profiles, social, leaderboards
hive.js               shared game shell
account.html          sign in, sign up, profile, invite link
chat.html             friends, groups, direct and group chat
settings.html         profile, difficulty, sound, motion, theme
contact.html          support and feedback forms
inbox.html            owner view of support messages
pro.html              PRO waitlist
health.html           database diagnostics
supabase-schema.sql   complete backend schema
```
