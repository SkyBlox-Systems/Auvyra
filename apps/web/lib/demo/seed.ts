import "server-only";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { hashPassword } from "../auth/password";
import { createClient } from "../azuracast";
import { saveEvent, savePoll, setRecordStatus } from "../services/community";
import { saveContent } from "../services/content";
import { saveDiscordActivity } from "../services/discord-activity";
import { savePresenter } from "../services/presenters";
import { saveShow } from "../services/shows";
import { importStation, type StationFile } from "../services/transfer";
import { SETUP_COMPLETE_KEY } from "../setup";
import { loadSiteConfig, saveSiteConfig } from "../site-config";
import { DEMO_LOGIN, isChristmasDay } from "./mode";

/**
 * The demo station: what every visitor finds after each reset. Everything goes through the same
 * services the dashboard uses, so it's all valid. Images are simple artwork that ships with Auvyra.
 */
const TIMEZONE = "Europe/London";

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function created(result: { ok: boolean; id?: string; message?: string; fields?: Record<string, string> }, what: string): string {
  if (!result.ok || !result.id) throw new Error(`The demo couldn't create ${what}: ${result.message ?? "invalid"} ${JSON.stringify(result.fields ?? {})}`);
  return result.id;
}

/** AzuraCast's public station list needs no API key, so the demo never holds one. */
async function connectAzuraCast(db: DatabaseAdapter, stationId: string, baseUrl: string, shortcode: string): Promise<void> {
  const client = createClient(baseUrl, null);
  const stations = await client.listStations();
  const chosen = stations.find((station) => station.shortcode === shortcode) ?? stations[0];
  if (!chosen) throw new Error("The demo's AzuraCast has no public station.");
  await db.integrations.upsert({
    stationId,
    type: "azuracast",
    config: { baseUrl, stationId: chosen.id, stationName: chosen.name, stationShortcode: chosen.shortcode, streamUrl: null },
    secret: null,
    status: "connected",
  });
}

export async function seedDemo(
  db: DatabaseAdapter,
  options: {
    appUrl: string;
    azuracastUrl: string;
    azuracastStation: string;
    /** Played instead of azuracastStation on Christmas Day, UK time. */
    christmasStation?: string;
    discord?: { applicationId: string; clientSecret: string };
    /** The demo's real owner, made alongside the shared login. */
    owner?: { email: string; password: string };
    /** What the real owner saved as the demo's starting point, used instead of the sample content. */
    startingPoint?: StationFile | null;
    now?: Date;
  },
): Promise<void> {
  const now = options.now ?? new Date();
  const art = (name: string) => `${options.appUrl.replace(/\/$/, "")}/demo-art/${name}.svg`;

  const owner: User = await db.users.createFirstOwner({ name: DEMO_LOGIN.name, email: DEMO_LOGIN.email, passwordHash: await hashPassword(DEMO_LOGIN.password) });
  const station = await db.stations.create({
    name: "Night Harbor FM",
    slug: "night-harbor-fm",
    description: "Late-night radio from the harbour: ambient, electronica and long conversations.",
    timezone: TIMEZONE,
  });
  const context = { db, user: owner, stationId: station.id };

  if (options.azuracastUrl) {
    // On Christmas Day, the Christmas station, when there is one. Resets are on the hour, UK time in
    // winter, so it starts at midnight on the 25th and ends at midnight on the 26th.
    const which = options.christmasStation && isChristmasDay(now) ? options.christmasStation : options.azuracastStation;
    // A demo without its stream still works as a dashboard to look around.
    await connectAzuraCast(db, station.id, options.azuracastUrl, which).catch(() => undefined);
  }

  // The real owner: an account of their own, made fresh each time, which nothing is locked for.
  const realOwner = options.owner
    ? await db.users.create({ name: "Demo owner", email: options.owner.email, passwordHash: await hashPassword(options.owner.password), role: "owner" }).catch(() => null)
    : null;

  // The demo as a Discord Activity, from the server's settings, since visitors can't change integrations.
  if (options.discord?.applicationId && options.discord.clientSecret) {
    const result = await saveDiscordActivity(context, { enabled: true, applicationId: options.discord.applicationId, clientSecret: options.discord.clientSecret });
    if (!result.ok) console.error("The demo's Discord Activity settings were refused:", result.message ?? JSON.stringify(result.fields ?? {}));
  }

  // What the real owner made the starting point comes back instead of the sample content.
  if (options.startingPoint) {
    const restored = await importStation({ db, user: realOwner ?? owner, station }, options.startingPoint, { applyDesign: true }).catch((error: unknown) => {
      console.error("The demo's saved starting point couldn't be restored, so it uses the sample content:", error instanceof Error ? error.message : error);
      return null;
    });
    if (restored) {
      await db.settings.set("global", SETUP_COMPLETE_KEY, true);
      await db.activityLogs.record({ stationId: station.id, actorId: null, action: "demo.reset", summary: "The demo started again from its saved starting point" });
      return;
    }
  }

  const site = await loadSiteConfig(db, station.id);
  await saveSiteConfig(db, station.id, { ...site, tagline: "Radio for the small hours", customCss: "" });

  const presenters = [
    { name: "Ana Reyes", photo: "ana", bio: "Ana has hosted Late Transit since the station began. Expect slow synths, rain sounds and phone calls from night-shift workers." },
    { name: "Tomás Okafor", photo: "tomas", bio: "Tomás runs Harbour Lights, a Saturday show of new electronic music and interviews with the people making it." },
    { name: "Mei Lin", photo: "mei", bio: "Mei presents Morning Fog, a gentle wake-up show with folk, field recordings and the shipping forecast." },
  ];
  const presenterIds: string[] = [];
  for (const presenter of presenters) {
    const result = await savePresenter(context, null, { name: presenter.name, photoUrl: art(presenter.photo), bio: presenter.bio, socialLinks: [], status: "active" });
    presenterIds.push(created(result, presenter.name));
  }

  const startDate = isoDate(new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000));
  const shows = [
    { name: "Late Transit", description: "Music for the drive home, and the people still up.", presenters: [0], days: [1, 3, 5], start: "23:00", minutes: 120, art: "ana" },
    { name: "Harbour Lights", description: "New electronic music and the people who make it.", presenters: [1], days: [6], start: "20:00", minutes: 180, art: "tomas" },
    { name: "Morning Fog", description: "A slow start: folk, field recordings and the forecast.", presenters: [2], days: [1, 2, 3, 4, 5], start: "06:00", minutes: 120, art: "mei" },
    { name: "The Long Wave", description: "Ambient music, all afternoon, with no talking.", presenters: [], days: [1, 2, 3, 4, 5, 6, 7], start: "13:00", minutes: 240, art: "wave" },
  ];
  for (const show of shows) {
    const result = await saveShow(context, null, {
      name: show.name,
      description: show.description,
      artworkUrl: art(show.art),
      presenterIds: show.presenters.map((index) => presenterIds[index]!),
      timezone: TIMEZONE,
      startDate,
      startTime: show.start,
      durationMinutes: show.minutes,
      recurrence: { frequency: "weekly", daysOfWeek: show.days, until: null },
      exceptions: [],
      isSpecialEvent: false,
      status: "active",
    });
    created(result, show.name);
  }

  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const posts: { kind: "news" | "articles"; title: string; slug: string; body: string; category: string; image: string | null; days: number }[] = [
    {
      kind: "news",
      title: "New transmitter on the north pier",
      slug: "new-transmitter-on-the-north-pier",
      body: "<p>Our new transmitter went live on Tuesday night, so listeners up the coast should hear us clearly for the first time.</p><p>Thanks to everyone who helped carry the mast up the pier in the rain.</p>",
      category: "Station news",
      image: "pier",
      days: 1,
    },
    {
      kind: "news",
      title: "Harbour Lights is now three hours long",
      slug: "harbour-lights-is-now-three-hours-long",
      body: "<p>From this Saturday, Tomás has an extra hour, from 20:00 to 23:00. The last hour is given over to live sets from local producers.</p>",
      category: "Schedule",
      image: "tomas",
      days: 3,
    },
    {
      kind: "news",
      title: "Send us your night sounds",
      slug: "send-us-your-night-sounds",
      body: "<p>Record a minute of what your night sounds like, wherever you are, and Ana will play the best ones on Late Transit.</p>",
      category: "Listeners",
      image: "ana",
      days: 6,
    },
    {
      kind: "articles",
      title: "Why we still play whole albums at 3am",
      slug: "why-we-still-play-whole-albums-at-3am",
      body: "<p>Once a week, after the news at three, we play one album from start to finish, with no talking. Here's why it has stayed.</p><h2>Nobody is in a hurry</h2><p>At that hour, the people listening have time. Some are working, some can't sleep, and most of them write in to say the album was the best part of their night.</p>",
      category: "Behind the scenes",
      image: "wave",
      days: 9,
    },
  ];
  for (const post of posts) {
    const result = await saveContent(context, post.kind, null, {
      title: post.title,
      slug: post.slug,
      body: post.body,
      excerpt: "",
      category: post.category,
      tags: [],
      featuredImageUrl: post.image ? art(post.image) : "",
      seoTitle: "",
      seoDescription: "",
      status: "published",
      publishedAt: daysAgo(post.days),
      showInNavigation: false,
    });
    created(result, post.title);
  }
  created(
    await saveContent(context, "pages", null, {
      title: "About",
      slug: "about",
      body: "<p>Night Harbor FM is a pretend station, made to show what Auvyra can do. Sign in to the dashboard with the details on the sign-in page and change anything you like. Everything goes back to how it was at the top of every hour.</p>",
      excerpt: "",
      category: "",
      tags: [],
      featuredImageUrl: "",
      seoTitle: "",
      seoDescription: "",
      status: "published",
      publishedAt: null,
      showInNavigation: true,
    }),
    "the About page",
  );

  const poll = created(
    await savePoll(context, null, {
      question: "What should Late Transit play more of?",
      options: [
        { id: "a", label: "Ambient" },
        { id: "b", label: "Old soul" },
        { id: "c", label: "Field recordings" },
      ],
      closesAt: "",
    }),
    "a poll",
  );
  await setRecordStatus(context, "poll", poll, "open");

  const event = created(
    await saveEvent(context, null, {
      title: "Night Harbor live on the pier",
      summary: "Three of our presenters, live from the north pier, with hot drinks.",
      description: "Bring a coat. The show goes out live at the same time.",
      imageUrl: "",
      location: "North pier",
      startsAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      endsAt: "",
      ticketUrl: "",
      ticketLabel: "",
    }),
    "an event",
  );
  await setRecordStatus(context, "event", event, "published");

  await db.settings.set("global", SETUP_COMPLETE_KEY, true);
  await db.activityLogs.record({ stationId: station.id, actorId: null, action: "demo.reset", summary: "The demo started fresh" });
}
