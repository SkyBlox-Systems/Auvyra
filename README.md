# Auvyra

**Your station. Your sound. Your platform.**

Auvyra is a free, open-source, self-hosted website and management platform for radio stations, powered by [AzuraCast](https://www.azuracast.com/).

[Website](https://auvyra.org) · [Documentation](https://docs.auvyra.org) · [Live demo](https://demo.auvyra.org)

> **Project status: pre-release.** Test it on your own station before relying on it.
>
> Auvyra is owned by SkyBlox Systems LTD. It integrates with AzuraCast but is not affiliated with or endorsed by the AzuraCast project.

## What works today

- A public station website with a live player that keeps playing between pages
- A drag and drop Site Builder with starter designs, more than 20 kinds of section, a media picker, a menu editor, version history and a preview
- Polls, competitions, events, and moderated shoutouts and comments
- Newsletters through your own mail server, with confirmed sign-ups and an unsubscribe link in every copy
- Optional listener accounts with saved favorites
- A notification bell and optional email alerts for your team, and team notices on every dashboard
- Live chat on the Listen page, answered and moderated from the Studio
- A broadcast desk for presenters, used with the Auvyra Live app for Windows: a mixer, two decks with automix, jingle pads and one-button going live, with no DJ password to type
- Discord and webhook announcements for shows, live DJs and new posts
- The station's own Discord bot, which you host yourself: a live now-playing message, your stream in a voice channel, and slash commands for requests, shoutouts, the schedule and polls
- A seasonal theme for Christmas, with snow, festive colours, decorations, a countdown and a greeting, between the dates you choose
- Announcements for visitors or your team that appear and disappear at set times
- Email reminders before a listener's saved shows, and cookie-free read counts for news and articles
- A support section with donation links and a fundraising goal
- Song requests, likes, charts, a searchable song log, podcasts, lyrics and site search
- A Studio screen for presenters on air
- A player that reconnects by itself, with audio bars that follow the music
- An embeddable player, RSS feed, calendar files and home screen install
- Maintenance mode, search engine and analytics settings, and data retention
- Nightly backups kept on the server, and a "Getting ready" checklist for launch
- Export and import, to move a station between servers and database engines with one file
- Contact and staff application forms with spam protection
- Listener analytics with a map of where people listen from and what on, a media library, and AutoDJ, playlist and song request controls
- Album, year and artwork for the playing track, from MusicBrainz and optionally Spotify
- A public API for the Auvyra listener app
- User management with server-enforced roles
- A nine-step setup wizard
- News and articles with a rich-text editor, drafts, previews and scheduled publishing
- Presenter profiles and a visual weekly schedule with recurring shows and exceptions
- Live now playing, song history, listeners and stream details from AzuraCast
- Station settings, and encrypted API key storage
- Secure sign-in, database-backed sessions and server-enforced roles
- Two-factor sign-in with authenticator apps and recovery codes, which owners can require for the whole team
- Sign-in alerts by email, a list of your signed-in devices, and a security checklist
- MongoDB, PostgreSQL, MySQL, MariaDB or SQLite, behind repository interfaces with shared contract tests
- Docker Compose deployment for every engine

## Quick start with Docker

You need a server with at least 2 GB of memory, 2 CPU cores and a 20 GB disk, with Docker and Compose v2, and Node.js 22.19 or newer.

```bash
git clone https://github.com/SkyBlox-Systems/Auvyra auvyra
cd auvyra
node scripts/generate-env.mjs
docker compose up -d
```

Open <http://localhost:3000/setup> and enter the `SETUP_TOKEN` from your `.env` file. Your station website is then live at <http://localhost:3000/>. To use another database, name its Compose file, such as `docker compose -f docker-compose.postgres.yml up -d`. There is one each for PostgreSQL, MySQL, MariaDB and SQLite.

## Local development

```bash
corepack enable
pnpm install
pnpm env:generate
docker run -d --name auvyra-mongo -p 127.0.0.1:27017:27017 -v auvyra-mongo:/data/db mongo:8
pnpm dev
```

| Command | What it does |
|---|---|
| `pnpm dev` | Starts the station website and dashboard on port 3000 |
| `pnpm build` | Builds every app for production |
| `pnpm start` | Serves the production build of the station website and dashboard |
| `pnpm test` | Runs unit and contract tests |
| `pnpm test:e2e` | Runs browser tests. See the Local Development docs |
| `pnpm typecheck` | Type-checks every package |
| `pnpm lint` | Runs ESLint |
| `pnpm db:init` | Checks the database and applies migrations |

Tests download a MongoDB binary the first time they run. Set `TEST_MONGODB_URL` to use your own server. The PostgreSQL contract suite is skipped unless `TEST_POSTGRES_URL` is set.

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_PROVIDER` | No | `mongodb` (default) or `postgresql` |
| `DATABASE_URL` | Yes | Connection string |
| `ENCRYPTION_KEY` | Yes | 64 hex characters. Encrypts stored API keys. Back this up |
| `SETUP_TOKEN` | Yes | At least 24 characters. Unlocks owner setup |
| `APP_URL` | No | Public address. `https://` enables secure cookies |
| `UPLOADS_DIR` | No | Where Media Library files are stored. Docker Compose sets this |
| `BACKUPS_DIR` | No | Where nightly backups are kept. Defaults to a `backups` folder beside the uploads |
| `TRUST_PROXY` | No | Set `true` behind a reverse proxy, so rate limits apply per visitor |
| `TRUSTED_PROXY_HOPS` | No | How many proxies are in front of Auvyra. Defaults to 1. Use 2 with a CDN in front of your proxy |
| `AZURACAST_ALLOW_PRIVATE_NETWORKS` | No | Allow AzuraCast on private addresses |
| `NEXT_PUBLIC_AUVYRA_URL` | No | Build-time. Where the Powered by Auvyra credit links to. Defaults to `https://auvyra.org` |

## Repository layout

```text
apps/web            The product: station website, dashboard and API
packages/ui         Design tokens and components
packages/database   Repository contracts, schemas, adapters, migrations
packages/azuracast  Typed AzuraCast client with SSRF protection
packages/config     Environment validation, encryption, TypeScript config
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please report security issues privately, as described in [SECURITY.md](SECURITY.md).

## License and trademarks

Copyright (c) 2026 SkyBlox Systems LTD. Auvyra and its logo are trademarks of SkyBlox Systems LTD.

Anyone can use, fork and customize Auvyra for free, but forks cannot rename it. See the [Auvyra License](LICENSE), which is the MIT License with a naming rule added, and the plain-language [trademark and copyright rules](TRADEMARKS.md).
