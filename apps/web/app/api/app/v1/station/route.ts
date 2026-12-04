import { appOff, absolute, answer, APP_API_VERSION, appSite, notReady } from "@/lib/app-api";
import { loadAppOptions } from "@/lib/app-options";
import { getEnv } from "@/lib/env";
import { version } from "@/package.json";

export const dynamic = "force-dynamic";

/** Who the station is, for the app's station list and colours. Also how the app checks an address is an Auvyra station. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  const { station, config, closed, system } = site;
  const app = await loadAppOptions(site.db, station.id);
  return answer(
    {
      auvyra: { api: APP_API_VERSION, version },
      id: station.id,
      name: station.name,
      tagline: config.tagline,
      description: station.description ?? "",
      url: new URL(getEnv().APP_URL).origin,
      logoUrl: absolute(station.branding.logoUrl),
      colors: { primary: station.branding.primaryColor, accent: station.branding.accentColor },
      timezone: station.timezone,
      // The language the station's website is in. The app follows it where it has a translation.
      language: config.language,
      features: {
        requests: config.features.requests,
        shoutouts: config.features.shoutouts,
        // Added in 1.2.0. Older stations leave these out, and the app treats missing as off.
        listenAgain: config.features.listenAgain,
        chat: config.features.chat,
        notifications: true,
      },
      // How the station's owners set the app up, under Listener App in the dashboard. Older apps ignore it.
      app: {
        accent: app.accent,
        welcome: app.welcome,
        startIn: app.startIn,
        tabs: { schedule: app.schedule, news: app.news },
        listen: { recentlyPlayed: app.recentlyPlayed, listenerCount: app.listenerCount && config.showListenerCount, visualiser: app.visualiser },
        links: app.links,
      },
      maintenance: closed ? { message: system.maintenance.message || "The station's website is closed for maintenance.", keepsPlaying: system.maintenance.keepPlayer } : null,
    },
    200,
    60,
  );
}
