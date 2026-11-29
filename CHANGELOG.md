# Changelog

What changed in each version of Auvyra, newest first. Versions follow [semantic versioning](https://semver.org/): a new major version (2.0) may change how something works, and the notes say so when it does. Minor versions (1.1, 1.2) add features, and patch versions (1.0.1) fix problems.

To update, see [Updates](https://docs.auvyra.org/dashboard/updates) in the docs. Back up first.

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
