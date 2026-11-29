import type { DatabaseAdapter, User } from "@auvyra/database";
import { isEmailReady, queueEmail, renderEmail, siteLink } from "./email";

/** "Edge on Windows", from a browser's user agent. Good enough to recognise a device, not to identify one. */
export function describeDevice(userAgent: string | null | undefined): string {
  const agent = userAgent ?? "";
  const browser =
    /Edg(e|A|iOS)?\//.test(agent) ? "Edge"
    : /OPR\/|Opera/.test(agent) ? "Opera"
    : /SamsungBrowser\//.test(agent) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(agent) ? "Firefox"
    : /Chrome\/|CriOS\//.test(agent) ? "Chrome"
    : /Safari\//.test(agent) ? "Safari"
    : null;
  const system =
    /iPad/.test(agent) ? "iPad"
    : /iPhone|iPod/.test(agent) ? "iPhone"
    : /Android/.test(agent) ? "Android"
    : /CrOS/.test(agent) ? "ChromeOS"
    : /Windows/.test(agent) ? "Windows"
    : /Mac OS X|Macintosh/.test(agent) ? "macOS"
    : /Linux/.test(agent) ? "Linux"
    : null;
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "An unknown device";
}

export interface AccountAlert {
  subject: string;
  heading: string;
  paragraphs: string[];
}

/**
 * A security email to one team member, in the station's colors. Sent only when a mail server is set up;
 * otherwise the activity history is the only record.
 */
export async function sendAccountAlert(db: DatabaseAdapter, user: Pick<User, "email">, alert: AccountAlert): Promise<void> {
  try {
    const { items } = await db.stations.list({ perPage: 1 });
    const station = items[0];
    if (!station || !(await isEmailReady(db, station.id))) return;
    const message = renderEmail(
      { name: station.name, primaryColor: station.branding.primaryColor },
      {
        subject: `${station.name}: ${alert.subject}`,
        heading: alert.heading,
        paragraphs: alert.paragraphs,
        action: { label: "Review your account", url: siteLink("/dashboard/account") },
        footer: "This is a security email about your dashboard account. It cannot be turned off.",
      },
    );
    await queueEmail(db, station.id, user.email, message);
  } catch {
    // An alert that cannot be sent must never stop someone signing in.
  }
}
