import "../station-fonts";
import "./design.css";
import { cn } from "@auvyra/ui";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AnalyticsScripts } from "@/components/station/analytics-scripts";
import { AccountProvider } from "@/components/station/account-context";
import { BuilderBridge } from "@/components/station/builder-bridge";
import { PlayerBar } from "@/components/station/player-controls";
import { PlayerProvider } from "@/components/station/player-provider";
import { CookieNotice, SiteMotion, SitePopup } from "@/components/station/site-extras";
import { StationFooter, StationHeader } from "@/components/station/station-chrome";
import { I18nProvider } from "@/components/station/i18n";
import { translator, type Translate } from "@/lib/i18n/languages";
import { MESSAGES } from "@/lib/i18n/messages";
import { getCurrentUser } from "@/lib/auth/session";
import { getPlayerView, type PlayerView } from "@/lib/azuracast";
import { forBrowser } from "@/lib/stream-pass-through";
import { loadAnnouncements, showingNow } from "@/lib/announcements";
import { brandingStyle, contrastRatio, resolveTheme } from "@/lib/branding";
import { getEnv } from "@/lib/env";
import { isDemo } from "@/lib/demo/mode";
import { DemoBanner } from "@/components/demo-banner";
import { formatDate, formatTime } from "@/lib/format";
import { maintenanceStatus } from "@/lib/system-config";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { loadSeasonal, seasonalColours, seasonalStatus } from "@/lib/seasonal";
import { Lights, SeasonBanner, Snow } from "@/components/station/seasonal";

// Everything here reads the database, which does not exist at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { station, config, system } = await getPublicSite();
  const description = system.seo.description || config.tagline || station.description || undefined;
  const shareImage = system.seo.shareImageUrl || station.branding.logoUrl;
  return {
    metadataBase: new URL(getEnv().APP_URL),
    // Lets the Auvyra browser extension and PreMiD tell an Auvyra station from any other site.
    generator: "Auvyra",
    // `absolute` stops the dashboard title template in the root layout applying here.
    title: { absolute: station.name, template: `%s · ${station.name}` },
    description,
    icons: station.branding.faviconUrl ? [station.branding.faviconUrl] : undefined,
    openGraph: { siteName: station.name, title: station.name, description, images: shareImage ? [shareImage] : undefined },
    robots: system.seo.allowIndexing && !isDemo() ? undefined : { index: false, follow: false },
    alternates: { types: { "application/rss+xml": "/feed.xml" } },
  };
}

/** "today at 14:00", or "on Nov 5, 2026 at 14:00", in the station's own time and language. */
function whenText(iso: string, timeZone: string, t: Translate = translator({}), locale = "en", now = new Date()): string {
  const date = new Date(iso);
  const time = formatTime(date, timeZone, locale);
  return formatDate(date, timeZone, locale) === formatDate(now, timeZone, locale) ? t("today at {time}", { time }) : t("on {date} at {time}", { date: formatDate(date, timeZone, locale), time });
}

function Maintenance({ name, logoUrl, message, back, t }: { name: string; logoUrl: string | null; message: string; back: string | null; t: Translate }) {
  return (
    <div className="grid min-h-dvh place-items-center p-6 pb-28 text-center">
      {/* A closed site is not worth listing, whatever the search settings say. */}
      <meta name="robots" content="noindex" />
      <main id="main">
        {/* eslint-disable-next-line @next/next/no-img-element -- the station's own logo, from any address */}
        {logoUrl && <img src={logoUrl} alt="" className="mx-auto mb-6 max-h-20 w-auto" />}
        <h1 className="font-display text-4xl font-semibold tracking-tight">{name}</h1>
        <p className="mx-auto mt-3 max-w-md text-lg text-muted">{message || t("We are making some improvements and will be back soon.")}</p>
        {back && <p className="mt-4 text-sm font-medium text-secondary">{t("Back {when}.", { when: back })}</p>}
      </main>
    </div>
  );
}

export default async function StationLayout({ children }: { children: ReactNode }) {
  const { db, station, config, system, navigation, preview } = await getPublicSite();
  const [seasonal, announcements] = await Promise.all([loadSeasonal(db, station.id), loadAnnouncements(db, station.id)]);
  // Outside its dates the seasonal theme is simply not there, so the site goes back to normal by itself.
  const season = seasonalStatus(seasonal) === "on" ? seasonal : null;
  const background = resolveTheme(config).background;
  const style = { ...brandingStyle(station.branding, config), ...(season?.colours.enabled ? seasonalColours(season.colours.scheme, background) : {}) };
  const lightSite = contrastRatio(background, "#000000") > contrastRatio(background, "#ffffff");
  const maintenance = maintenanceStatus(system.maintenance);
  const staff = maintenance === "on" || maintenance === "scheduled" ? await getCurrentUser() : null;
  const messages = MESSAGES[config.language];
  const t = translator(messages);

  // Signed-in staff still see the site, so they can check their work before reopening.
  if (maintenance === "on" && !staff) {
    const live = system.maintenance.keepPlayer ? forBrowser(await getPlayerView(station.id, config.showListenerCount).catch((): PlayerView => ({ state: "unavailable" })), system.streaming.passThrough) : null;
    const page = (
      <Maintenance
        name={station.name}
        logoUrl={station.branding.logoUrl}
        message={system.maintenance.message}
        back={system.maintenance.endsAt ? whenText(system.maintenance.endsAt, station.timezone, t, config.language) : null}
        t={t}
      />
    );
    return (
      <div style={style} lang={config.language} data-site className="group/station relative isolate min-h-dvh bg-background font-sans text-foreground">
        <I18nProvider language={config.language} messages={messages}>
          {live?.state === "ok" ? (
            <PlayerProvider initial={live} stationName={station.name} features={config.features} bars={{ style: config.design.barStyle, color: config.design.barColor }}>
              {page}
              <PlayerBar compact={config.design.playerBar === "compact"} />
            </PlayerProvider>
          ) : (
            page
          )}
        </I18nProvider>
      </div>
    );
  }

  const staffBanner =
    staff && !preview
      ? maintenance === "on"
        ? `Maintenance mode is on: visitors see the maintenance page${system.maintenance.endsAt ? ` until ${whenText(system.maintenance.endsAt, station.timezone)}` : ""}.`
        : `Maintenance mode starts ${whenText(system.maintenance.startsAt, station.timezone)}.`
      : null;

  const player = forBrowser(await getPlayerView(station.id, config.showListenerCount).catch((): PlayerView => ({ state: "unavailable" })), system.streaming.passThrough);
  const { announcement, design } = config;
  const listener = config.features.accounts ? await getCurrentListener() : null;
  const account = listener ? { name: listener.name } : null;

  return (
    <div
      style={style}
      lang={config.language}
      data-site
      data-buttons={design.buttons}
      data-cards={design.cards}
      data-headings={design.headings}
      data-case={design.headingCase}
      data-pattern={design.pattern}
      data-season={season ? (season.colours.enabled ? season.colours.scheme : "plain") : undefined}
      data-season-hat={season?.decorations.hat ? "" : undefined}
      data-season-cardsnow={season?.decorations.cardSnow ? "" : undefined}
      data-season-light={season && lightSite ? "" : undefined}
      className="group/station relative isolate flex min-h-dvh flex-col bg-background pb-[4.5rem] font-sans text-foreground"
    >
      {design.backgroundImage && (
        <div
          aria-hidden="true"
          className={cn("inset-0 -z-10 bg-cover bg-center", design.backgroundFixed ? "fixed" : "absolute")}
          style={{ backgroundImage: `linear-gradient(color-mix(in srgb, var(--background) ${design.backgroundDim}%, transparent), color-mix(in srgb, var(--background) ${design.backgroundDim}%, transparent)), url(${JSON.stringify(design.backgroundImage)})` }}
        />
      )}
      {config.customCss && <style dangerouslySetInnerHTML={{ __html: config.customCss }} />}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        {t("Skip to content")}
      </a>
      <I18nProvider language={config.language} messages={messages}>
        <AccountProvider account={account}>
          <PlayerProvider initial={player} stationName={station.name} features={config.features} bars={{ style: design.barStyle, color: design.barColor }}>
            {isDemo() && <DemoBanner />}
            {staffBanner && (
              <p role="status" className="border-b border-warning/40 bg-warning/15 px-4 py-2 text-center text-sm font-medium text-foreground">
                {staffBanner}{" "}
                <Link href="/dashboard/system" className="underline underline-offset-2">
                  Change this
                </Link>
              </p>
            )}
            {announcement.enabled && announcement.text && (
              <p className="bg-primary px-4 py-2 text-center text-sm font-medium text-primary-foreground">
                {announcement.href ? (
                  <Link href={announcement.href} className="underline-offset-2 hover:underline">
                    {announcement.text}
                  </Link>
                ) : (
                  announcement.text
                )}
              </p>
            )}
            {showingNow(announcements, "visitors").map((item) => (
              <p key={item.id} data-announcement className="border-b border-border bg-elevated px-4 py-2 text-center text-sm font-medium text-foreground">
                {item.href ? (
                  <Link href={item.href} className="underline-offset-2 hover:underline">
                    {item.text}
                  </Link>
                ) : (
                  item.text
                )}
              </p>
            ))}
            {season && <SeasonBanner season={season} timezone={station.timezone} />}
            <StationHeader
              name={station.name}
              logoUrl={station.branding.logoUrl}
              navigation={navigation}
              showListenButton={config.showListenButton}
              showRequestButton={config.showRequestButton && config.features.requests}
              centered={config.headerStyle === "centered"}
              sticky={config.stickyHeader}
              logoSize={design.logoSize}
              searchable={config.features.search && design.headerSearch}
              ticker={design.ticker}
              socialLinks={design.headerSocials ? station.socialLinks : []}
              accounts={config.features.accounts}
            />
            {season?.decorations.lights && <Lights />}
            <main id="main" className="flex-1">
              {children}
            </main>
            <StationFooter
              name={station.name}
              text={config.footerText}
              navigation={config.footerShowMenu ? navigation : []}
              extraLinks={config.footerLinks}
              socialLinks={station.socialLinks}
              showPoweredBy={config.showPoweredBy}
              copyright={config.footerCopyright}
              contact={config.contactInfo}
              newsletter={config.features.newsletter}
            />
            <PlayerBar compact={design.playerBar === "compact"} />
          </PlayerProvider>
        </AccountProvider>
        {season?.snow.enabled && <Snow amount={season.snow.amount} />}
        {design.motion && <SiteMotion />}
        {config.cookieNotice.enabled && !preview && <CookieNotice notice={config.cookieNotice} />}
        {config.popup.enabled && config.popup.heading && !preview && <SitePopup popup={config.popup} />}
      </I18nProvider>
      {preview ? <BuilderBridge /> : <AnalyticsScripts analytics={system.analytics} />}
    </div>
  );
}
