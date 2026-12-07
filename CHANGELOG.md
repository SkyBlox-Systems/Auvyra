# Changelog

What changed in each version of Auvyra, newest first. Versions follow [semantic versioning](https://semver.org/): a new major version (2.0) may change how something works, and the notes say so when it does. Minor versions (1.1, 1.2) add features, and patch versions (1.0.1) fix problems.

To update, see [Updates](https://docs.auvyra.org/dashboard/updates) in the docs. Back up first.

## 1.3.0

### Promotions

Put your station in front of people looking for something new to listen to. **Promotions**, in the dashboard, puts your station and what's on at it on [auvyra.org/promotions](https://auvyra.org/promotions). Only owners can change it.

- **Your station's own page on auvyra.org**, and a card on the promotions page: a summary, a description of up to 3,000 characters, up to five genres, where you are and your language, a banner, a gallery of up to six pictures, a Listen live link, and links to your pages on Discord, Instagram, Facebook, X, Bluesky, Threads, TikTok, YouTube, Twitch, SoundCloud and Mixcloud.
- **Events, offers and news**: up to ten at a time, each shown for up to 30 days. Each has a description, a main picture and up to four more, a link with a button of your own, such as Get tickets, and for an event when and where it happens, or for an offer a code to use.
- **Live as soon as you save.** Visitors can search the promotions page and filter it by genre.
- Pictures are chosen or uploaded from the Media Library. Pictures and links have to be on your own website, which must be on HTTPS and reachable from the internet, so auvyra.org can check the promotions really come from you. Text is shown as plain text.
- SkyBlox Systems can take down anything that shouldn't be there.

### The demo

- On Christmas Day the demo can play another station on its AzuraCast, such as one with a Christmas playlist (`AUVYRA_DEMO_CHRISTMAS_STATION`).
- The demo can have an owner of its own (`AUVYRA_DEMO_OWNER_EMAIL` and `AUVYRA_DEMO_OWNER_PASSWORD`). Nothing is locked for them, and **Use this as the demo's starting point**, in System, makes what they've set up come back after every hourly reset, instead of the sample station.

## 1.2.0

### Security

This release hardens Auvyra after a security review. Update when you can.

- Updates are signed. The updater installs only a release signed with SkyBlox Systems' release key, checks that the download, its image and its version all match what was signed, and never goes back to an older version. It now takes releases only; following every change on GitHub is for development copies, with `AUVYRA_UPDATE_CHANNEL=main`.
- The updater and the web container no longer share a folder they can both write to. The updater recreates itself with the new setup after updating; if it can't, run `docker compose up -d` once.
- Rate limits never lock everyone out at once. Signing in is slowed down for an account that's being guessed at, but the right password always works. Behind a reverse proxy, set `TRUST_PROXY=true`: Auvyra now says in its log when it should be.
- Keeping a saved email password or S3 secret from an empty box only works for the same server and account.
- The mail server is held to the same rules as webhooks: a private address needs `AZURACAST_ALLOW_PRIVATE_NETWORKS=true`.
- Importing a station takes in only what an export of the same kind holds. Exports and backups no longer contain listeners' passwords: after a move, listeners set a new one with **Forgot your password?**.
- Changing a listener's password signs them out everywhere else. Accounts that nobody confirms within a week are deleted while email is set up.
- Smaller fixes: limits on password and code checks inside a session, request size limits, the shared stream limit, Discord messages showing listeners' text as typed, and the search page with a repeated `q`.

### The Auvyra app

These need the Auvyra app 0.2 or later on the listener's phone.

- Listen again in the app: the recordings your station shares play on the phone, with the lock screen's controls, and can be skipped through.
- Recently played, presenters and the live chat in the app. The chat is the same room as on your website, and the Studio can answer and moderate it as before.
- Notifications: listeners can ask to hear when a DJ goes live, when any show starts, or when one show they follow starts. They're sent through Expo's push service. Your station keeps only each phone's push token and what it follows, never exports them, and forgets a phone that removes the app.
- The app follows your website's language, set in the Site Builder, where it has a translation.

## 1.1.0

### The station website

- Your website in another language. Choose Spanish, French, German, Portuguese, Italian or Dutch in the Site Builder, under Features. Everything Auvyra writes changes, including dates and the messages listeners get, and your own words stay as you wrote them. The dashboard stays in English.
- Listen again: recordings of your live shows, from AzuraCast, on a page of their own, on each show's page and in a podcast feed. It starts off. You choose which recordings are public under Listen Again in the dashboard.
- An http stream now plays on an https website: when browsers would block it, Auvyra passes the stream through your website instead. You can turn this off in System Settings.

### The dashboard

- S3-compatible storage, under **Storage**: keep the Media Library's pictures in AWS S3, Cloudflare R2, Backblaze B2, MinIO or similar, and a copy of each backup there too. Pictures already on the server can be moved across.
- Patch notes in the dashboard, under **What's New**, and a notice after an update saying what version Auvyra is now.
- A limit on how much the Media Library holds, 5 GB to begin with, which an owner can change in System Settings. The Media Library shows how much is in use.
- Auvyra Live for Mac, for Macs with Apple silicon, alongside the Windows app. Go Live links to both.

### Installing and updating

- Ready-made images: `docker compose up -d` downloads Auvyra instead of building it on your server, so installing and updating take a minute or two. Updates from the dashboard download the new image too.
- A one-line installer for Linux servers: `curl -fsSL https://auvyra.org/install.sh | sudo sh`. It checks the server, installs Docker and Compose v2 if they're missing, sets everything up and starts Auvyra.
- HTTPS built in: give the installer a domain, or turn on the HTTPS add-on, and Caddy gets and renews a certificate by itself.
- Auvyra checks the server meets its minimum of 2 GB of memory, 2 CPU cores and a 20 GB disk, when it's installed and each time it starts, and says what's short if it doesn't.
- Troubleshooting covers servers without Compose v2, and a build that runs out of memory.

## 1.0.0

The first public version.

### The station website

- A public website for your station, with a live player that keeps playing as listeners move between pages and reconnects by itself.
- A drag and drop Site Builder: starter designs, more than 20 kinds of section, themes, fonts, a media picker, a menu editor, version history and a preview.
- News and articles with drafts, previews and scheduled publishing. Presenter profiles, and a weekly schedule with recurring shows and exceptions.
- Presenter photos uploaded from the dashboard, by managers or by presenters for their own profile. While someone is live, the homepage shows who it is, with their photo, matched from their Auvyra Live account or the AzuraCast DJ names linked to their profile.
- Song requests, likes, charts, a searchable song log, podcasts and site search.
- Live lyrics under the player, following the song line by line, from your music files or LRCLIB. They are timed against your own stream, which the station can measure for you, and listeners can nudge the timing for their own player.
- The song on air changes on the page within a few seconds of it changing on air, and straight away when a listener comes back to the tab.
- Song details: the album, year and artwork for the track that is playing, from MusicBrainz, and from Spotify if you add your own keys.
- Polls, competitions, events, shoutouts, comments and live chat, all moderated.
- Optional listener accounts with favorites and show reminders.
- Newsletters through your own mail server, with confirmed sign-ups.
- An embeddable player, RSS feeds, calendar files and home screen install.
- A seasonal theme for Christmas: falling snow, festive colours, lights, a Santa hat on your logo, a countdown and a greeting. Each part has its own switch, and the whole theme starts and ends on the dates you choose.
- Announcements for visitors or your team that appear and disappear at set times.

### The dashboard

- A nine-step setup wizard, and a "Getting ready" checklist that ticks itself off as you prepare to launch.
- Live now playing, listeners, AutoDJ, playlist and song request controls from AzuraCast.
- Analytics: listener trends, the busiest hours, most played tracks, most read posts, and a map of where people are listening from and what they listen on.
- A Studio screen for presenters on air.
- Team roles enforced on the server, two-factor sign-in, sign-in alerts and a security checklist.
- Team notices, a notification bell and optional email alerts.
- Maintenance mode, search engine settings, data retention, and health checks.
- Nightly backups kept on the server, with a download for each one.
- Export and import, to move a station between servers and database engines with one file.
- Import from another dashboard: presenters, shows, news, pages and newsletter subscribers from a WordPress site or export file (with the Radio Station plugin's shows and schedule), LibreTime or Airtime, or a spreadsheet. It shows what it found first, copies pictures across, and never doubles anything up.
- Updates from the dashboard, automatic or by hand.

### Discord

- Announcements to Discord and other webhooks for shows, live DJs and new posts.
- The station's own Discord bot, which you host yourself: a live now-playing message, your stream in a voice channel, slash commands for requests, shoutouts, the schedule and polls, and a private channel for your team.
- A Discord Activity, so a server can listen together.

### Apps and browsers

- A broadcast desk for presenters, with the Auvyra Live app for Windows. Presenters sign in with their Auvyra account and go live with one button: the station makes each of them a DJ account in AzuraCast, so nobody types a server address, port or password. The desk has a mixer for two microphones and the computer's sound, two decks with a crossfader and automix, twelve jingle pads, automatic talkover, track names for listeners, and a recording of the show. Owners choose which parts of the desk presenters see, and presenters who prefer BUTT, Mixxx or another program can see their own connection details instead. Presenters download the app from **Go Live** in the dashboard.
- The Auvyra listener app for Android and iPhone, which plays any Auvyra station. Owners choose its colour, tabs, welcome line and links under **Listener App** in the dashboard.
- A versioned public API, under `/api/app/v1`, for the app and for anyone's own apps and widgets.
- A browser extension that shows what you are listening to on Discord.

### Running it

- MongoDB, PostgreSQL, MySQL, MariaDB or SQLite. Every engine passes the same tests.
- Docker Compose files for each engine.
