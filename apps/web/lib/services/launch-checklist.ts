import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import type { FormResult } from "../forms";
import { loadBackupSettings } from "./backups";
import { isEmailReady } from "./email";

const DISMISSED_KEY = "launch.checklist.dismissed";

export interface LaunchStep {
  key: string;
  label: string;
  /** Why it matters, in a sentence. */
  why: string;
  href: string;
  done: boolean;
}

/** What a station needs before it opens to listeners. Each step is checked against what is really there. */
export async function launchSteps(db: DatabaseAdapter, station: Station, appUrl: string): Promise<LaunchStep[]> {
  const stationId = station.id;
  const [azuracast, shows, presenters, news, articles, pages, emailReady, backups] = await Promise.all([
    db.integrations.find(stationId, "azuracast"),
    db.shows.listActive(stationId),
    db.presenters.list({ stationId }, { perPage: 1 }),
    db.news.count({ stationId, status: "published" }),
    db.articles.count({ stationId, status: "published" }),
    db.pages.list({ stationId, status: "published" }, { perPage: 50 }),
    isEmailReady(db, stationId),
    loadBackupSettings(db, stationId),
  ]);
  const hasPrivacyPage = pages.items.some((page) => /privacy/i.test(`${page.slug} ${page.title}`));
  return [
    { key: "azuracast", label: "Connect AzuraCast", why: "So the website can play your stream and show what is on.", href: "/dashboard/integrations", done: azuracast !== null },
    { key: "logo", label: "Add your logo", why: "It appears in the header, in emails and when your site is shared.", href: "/builder", done: Boolean(station.branding.logoUrl) },
    { key: "show", label: "Put a show on the schedule", why: "Listeners see what is on now and next.", href: "/dashboard/schedule", done: shows.length > 0 },
    { key: "presenter", label: "Add a presenter", why: "Each presenter gets a profile page and their shows.", href: "/dashboard/presenters", done: presenters.total > 0 },
    { key: "post", label: "Publish your first news story or article", why: "An empty news page looks like a closed station.", href: "/dashboard/news", done: news + articles > 0 },
    { key: "privacy", label: "Publish a privacy policy page", why: "Listeners can send you their details, and most countries ask you to explain what you do with them.", href: "/dashboard/pages", done: hasPrivacyPage },
    { key: "email", label: "Set up email", why: "For newsletters, password resets and replies to listeners.", href: "/dashboard/integrations", done: emailReady },
    { key: "https", label: "Serve the website over HTTPS", why: "Browsers warn visitors away from sites without it, and sign-in cookies are only secure with it.", href: "/dashboard/system", done: appUrl.startsWith("https://") },
    { key: "backups", label: "Switch on nightly backups", why: "So a mistake or a failed disk does not cost you the station.", href: "/dashboard/system", done: backups.enabled },
  ];
}

export async function isChecklistDismissed(db: DatabaseAdapter, stationId: string): Promise<boolean> {
  return (await db.settings.get(stationId, DISMISSED_KEY))?.value === true;
}

export async function dismissChecklist(db: DatabaseAdapter, user: User, stationId: string): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return { ok: false, message: "You do not have permission to hide this." };
  await db.settings.set(stationId, DISMISSED_KEY, true);
  return { ok: true };
}
