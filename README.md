# Meshkat's Gaming World

A full-stack browser gaming platform: 14 playable games on one shared shell, with accounts,
friends, groups, chat, notifications and global leaderboards, backed by Supabase (Postgres +
Auth + Realtime) and served as plain static files.

**Live:** https://meshkats-games.traesite.cn

No build step, no framework, no bundler. Every game is a single HTML file that pulls in three
small shared modules (`config.js`, `cloud.js`, `hive.js`).

---

## Games

| Game | File | Engine |
|---|---|---|
| Meshkat Runner 3D | `runner3d.html` | Three.js (WebGL) |
| Moto 3D | `moto3d.html` | Three.js (WebGL) |
| Archery | `archery.html` | Three.js (WebGL) |
| Flappy Dragon | `flappy.html` | Canvas 2D |
| Neon Stack | `stack.html` | Canvas 2D |
| Shadow Duel | `shadowduel.html` | Canvas 2D |
| Cave Explorer | `cave.html` | Canvas 2D |
| Void Blaster | `blaster.html` | Canvas 2D |
| Zombie Outbreak | `zombie.html` | Canvas 2D |
| Sky Racer | `racer.html` | Canvas 2D |
| Candy Rush | `candy.html` | Canvas 2D |
| Simple War | `simplewar.html` | Canvas 2D |
| Chess | `chess.html` | Canvas 2D + minimax |
| Checkers | `checkers.html` | Canvas 2D + alpha-beta |

All art is procedural — no image, font or audio assets. The only external dependency is
Three.js r0.185.1, pulled through an import map.

---

## Architecture

```
browser
  index.html ......... landing page, game catalogue, global top 100
  <game>.html ........ one file per game (2D canvas or WebGL)
  config.js .......... Supabase URL + publishable key
  cloud.js ........... Supabase client: auth, profiles, friends, groups,
                       chat, notifications, support, leaderboards
  hive.js ............ shared game shell: high-DPI canvas sizing,
                       leaderboard panel, challenge links, collapsed menu
        |
        | HTTPS (REST + RPC + WebSocket)
        v
Supabase
  Postgres + RLS ..... profiles, friendships, groups, group_members,
                       dm_messages, group_messages, scores, run_sessions,
                       pro_orders, support_messages
  Auth ............... email + password, JWT
  Realtime ........... postgres_changes on messages and friend requests
```

### Rendering model

2D games draw into a fixed 400 x 600 logical space. `hive.js` sizes the canvas backing store to
`displaySize x devicePixelRatio` (capped) and maps the logical space onto it, so every game is
sharp on a phone and on a 2K monitor without a single bitmap asset. WebGL games opt out and let
Three.js manage their canvas.

### Security model

- Only the publishable (anon) key ships to the browser; every table has row-level security.
- `profiles` uses **column-level grants** — a player may only change `username` and `avatar`,
  so nobody can grant themselves PRO or rewrite their invite code.
- Leaderboard writes go through `submit_score()`, never a client insert. The server opens a
  timed `run_session` when a game page loads, so the elapsed time used to judge a score is
  measured in Postgres; scores above a plausible points-per-second rate, too early, or beyond a
  daily cap are rejected.
- Support inbox reads are restricted to the owner's auth uid in a private schema, not just the
  JWT email claim.
- `grant_pro()` is revoked from `public`, `anon` and `authenticated`.

### Backend setup

`supabase-schema.sql` is idempotent and contains 15 sections. Paste the whole file into the
Supabase SQL editor and run it. It creates the tables, indexes, RLS policies, grants,
security-definer functions, realtime publication and the support inbox.

---

## Run locally

Any static server works; the site has no build step.

```powershell
python -m http.server 8080
# then open http://localhost:8080/index.html
```

Opening `index.html` straight from disk will not work for the 3D pages, because ES modules and
the WebGL import map need an HTTP origin.

---

## Deploy

### GitHub Pages (this repository)

1. Push these files to the repository root.
2. Settings -> Pages -> Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
3. The site appears at `https://<user>.github.io/<repo>/`.

All internal links are relative, and generated links (invites, challenge pages) derive their
base path at runtime, so the site works from a project subpath as well as from a domain root.

### Custom domain

Add a `CNAME` file containing just the bare domain, for example:

```
www.meshkats-games.io
```

then point `www` at `<user>.github.io` with a CNAME record. Enable *Enforce HTTPS* in the Pages
settings. For an apex domain, use GitHub's A records instead.

### Mirror

The same files are also published through Trae's static host at
https://meshkats-games.traesite.cn. Both copies share one Supabase project, so accounts, chat
and leaderboards are common to both.

---

## Notes

- `health.html` is a maintainer diagnostics page. It is intentionally not linked from the UI.
- `supabase-schema.sql` contains no secrets: the publishable key is public by design and RLS is
  what protects the data. It is published as a template — replace the `owner@example.com`
  placeholders with the address you sign up with before running it.
- Anonymous requests are rejected on every table (verified against the live project); clients
  only reach data through row-level security and the security-definer functions.
