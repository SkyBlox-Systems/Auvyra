"use client";

import { Button, cn, Dialog, DialogTitle, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, LogoMark, SheetContent, SignalBars } from "@auvyra/ui";
import { ChevronDown, CircleUser, Clock3, Disc3, Mail, MapPin, Menu, MessageCircle, Phone, Radio, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ComponentProps } from "react";
import type { NavigationItem, SiteConfig } from "@/lib/site-config";
import { useAccount } from "./account-context";
import { BrandIcon } from "./brand-icon";
import { NewsletterForm } from "./community";
import { useT } from "./i18n";
import { usePlayer } from "./player-provider";

/** Set at build time. No address is assumed: the credit is plain text without one. */
const productUrl = process.env.NEXT_PUBLIC_AUVYRA_URL || "https://auvyra.org";

/** The rest go under More, so a long menu cannot run into the header buttons. */
const INLINE_LINKS = 6;

const LOGO_SIZES = { small: "h-7", medium: "h-9", large: "h-12" };

export interface NavLink {
  label: string;
  href: string;
}

type SocialLink = { platform: string; url: string };

/** Passes on any other props, because the More menu's items hand it their focus handling. */
function SiteLink({ link, onNavigate, className, ...props }: { link: NavLink; onNavigate?: () => void } & ComponentProps<"a">) {
  const pathname = usePathname();
  // A station's own labels stay as they are. The ones Auvyra starts with are translated.
  const label = useT()(link.label);
  const external = link.href.startsWith("http");
  if (external) {
    return (
      <a {...props} href={link.href} rel="noopener noreferrer" onClick={onNavigate} className={className}>
        {label}
      </a>
    );
  }
  const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
  return (
    <Link {...props} href={link.href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cn(className, active && "text-foreground")}>
      {label}
    </Link>
  );
}

/** One line of what is on, scrolling under the header. Twice over, so the loop has no seam. */
function NowPlayingTicker() {
  const { view } = usePlayer();
  const t = useT();
  if (view?.state !== "ok" || !view.song) return null;
  const track = (song: { title: string; artist: string }) => (song.artist ? t("{title} by {artist}", { title: song.title, artist: song.artist }) : song.title);
  const parts = [t("Now playing: {track}", { track: track(view.song) }), ...(view.next ? [t("Up next: {track}", { track: track(view.next) })] : [])];
  const line = parts.join("   •   ");
  return (
    <div className="overflow-hidden border-t border-border bg-surface/70 py-1 text-xs whitespace-nowrap text-muted">
      <p aria-label={line} className="site-ticker">
        <span aria-hidden="true">
          {line}&emsp;•&emsp;{line}&emsp;•&emsp;
        </span>
        <span aria-hidden="true">
          {line}&emsp;•&emsp;{line}&emsp;•&emsp;
        </span>
      </p>
    </div>
  );
}

function MenuLinks({ links }: { links: NavigationItem[] }) {
  const t = useT();
  const text = "text-sm whitespace-nowrap text-muted decoration-primary decoration-2 underline-offset-[6px] transition-colors hover:text-foreground aria-[current=page]:underline";
  return links.map((link) =>
    link.children.length > 0 ? (
      <DropdownMenu key={`${link.href}-${link.label}`}>
        <DropdownMenuTrigger className="flex items-center gap-1 text-sm whitespace-nowrap text-muted transition-colors hover:text-foreground">
          {t(link.label)} <ChevronDown className="size-3.5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {[link, ...link.children].map((child) => (
            <DropdownMenuItem key={`${child.href}-${child.label}`} asChild>
              <SiteLink link={child} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : (
      <SiteLink key={`${link.href}-${link.label}`} link={link} className={text} />
    ),
  );
}

export function StationHeader({
  name,
  logoUrl,
  navigation,
  showListenButton,
  showRequestButton,
  centered,
  sticky,
  logoSize,
  searchable,
  ticker,
  socialLinks,
  accounts,
}: {
  name: string;
  logoUrl: string | null;
  navigation: NavigationItem[];
  showListenButton: boolean;
  showRequestButton: boolean;
  centered: boolean;
  sticky: boolean;
  logoSize: SiteConfig["design"]["logoSize"];
  searchable: boolean;
  ticker: boolean;
  socialLinks: SocialLink[];
  accounts: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { status } = usePlayer();
  const account = useAccount();
  const t = useT();
  const accountLink = { label: account ? t("Your account") : t("Sign in"), href: account ? "/account" : "/account/sign-in" };
  const brand = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={name} className={cn("w-auto max-w-44 object-contain", LOGO_SIZES[logoSize])} />
  ) : (
    // The Auvyra mark holds the place until a station adds its own logo.
    <span className="flex min-w-0 items-center gap-2">
      <LogoMark className="shrink-0 text-foreground" />
      <span className="truncate font-display text-xl font-semibold tracking-tight">{name}</span>
    </span>
  );

  return (
    <header data-builder-id="header" data-builder-label="Header" className={cn("top-0 z-40 border-b border-border bg-background/75 backdrop-blur-xl backdrop-saturate-150", sticky && "sticky")}>
      <div className={cn("site-width mx-auto flex items-center gap-x-6 px-4 sm:px-8", centered ? "min-h-16 flex-wrap justify-center gap-y-2 py-3 lg:flex-col" : "h-16")}>
        <Link href="/" data-brand className="min-w-0 rounded-md lg:shrink-0" aria-label={t("{name} home", { name })}>
          {brand}
        </Link>
        <nav aria-label={t("Main")} className="hidden items-center gap-5 lg:flex">
          <MenuLinks links={navigation.slice(0, INLINE_LINKS)} />
          {navigation.length > INLINE_LINKS && (
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-1 text-sm whitespace-nowrap text-muted transition-colors hover:text-foreground">
                {t("More")} <ChevronDown className="size-3.5" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {navigation.slice(INLINE_LINKS).flatMap((link) => [link, ...link.children]).map((link) => (
                  <DropdownMenuItem key={`${link.href}-${link.label}`} asChild>
                    <SiteLink link={link} />
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </nav>
        <div className={cn("flex shrink-0 items-center gap-2", centered ? "lg:hidden" : "ml-auto")}>
          {socialLinks.map((link) => (
            <a key={link.url} href={link.url} rel="noopener noreferrer me" aria-label={link.platform} className="hidden text-muted transition-colors hover:text-foreground xl:block">
              <BrandIcon platform={link.platform} className="size-4" />
            </a>
          ))}
          {searchable && (
            <Button asChild variant="ghost" size="icon" className="hidden size-10 sm:inline-flex">
              <Link href="/search" aria-label={t("Search")} title={t("Search")}>
                <Search aria-hidden="true" />
              </Link>
            </Button>
          )}
          {accounts && (
            <Button asChild variant="ghost" size="icon" className="hidden size-10 sm:inline-flex">
              <Link href={accountLink.href} aria-label={accountLink.label} title={accountLink.label}>
                <CircleUser aria-hidden="true" />
              </Link>
            </Button>
          )}
          {showRequestButton && (
            <Button asChild variant="secondary" size="sm" className="hidden h-10 px-3.5 sm:inline-flex">
              <Link href="/requests">
                <Disc3 aria-hidden="true" /> {t("Request")}
              </Link>
            </Button>
          )}
          {showListenButton && (
            <Button asChild size="sm" className="h-10 px-4">
              <Link href="/listen">
                {status === "playing" ? <SignalBars /> : <Radio aria-hidden="true" />} {t("Listen live")}
              </Link>
            </Button>
          )}
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" className="size-11 lg:hidden" aria-label={t("Open menu")}>
                <Menu aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <SheetContent aria-describedby={undefined} className="overflow-y-auto p-5">
              <DialogTitle className="sr-only">{t("Menu")}</DialogTitle>
              <p className="font-display text-lg font-semibold">{name}</p>
              <nav aria-label={t("Mobile")} className="mt-6 grid gap-3">
                {navigation.map((link) => (
                  <div key={`${link.href}-${link.label}`} className="grid gap-2">
                    <SiteLink link={link} onNavigate={() => setOpen(false)} className="text-lg text-muted" />
                    {link.children.map((child) => (
                      <SiteLink key={`${child.href}-${child.label}`} link={child} onNavigate={() => setOpen(false)} className="pl-3 text-muted" />
                    ))}
                  </div>
                ))}
                {searchable && <SiteLink link={{ label: "Search", href: "/search" }} onNavigate={() => setOpen(false)} className="text-lg text-muted" />}
                {accounts && <SiteLink link={accountLink} onNavigate={() => setOpen(false)} className="text-lg text-muted" />}
              </nav>
            </SheetContent>
          </Dialog>
        </div>
      </div>
      {ticker && <NowPlayingTicker />}
    </header>
  );
}

function ContactLine({ icon: Icon, children }: { icon: typeof Mail; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </li>
  );
}

/** Only what the station filled in, on the Contact page and in the footer. */
export function ContactDetails({ contact }: { contact: SiteConfig["contactInfo"] }) {
  const t = useT();
  const whatsapp = contact.whatsapp.replace(/[^\d]/g, "");
  return (
    <ul className="grid gap-2 text-sm text-muted">
      {contact.email && (
        <ContactLine icon={Mail}>
          <a href={`mailto:${contact.email}`} className="hover:text-foreground">
            {contact.email}
          </a>
        </ContactLine>
      )}
      {contact.phone && (
        <ContactLine icon={Phone}>
          <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="hover:text-foreground">
            {contact.phone}
          </a>
        </ContactLine>
      )}
      {whatsapp && (
        <ContactLine icon={MessageCircle}>
          <a href={`https://wa.me/${whatsapp}`} rel="noopener noreferrer" className="hover:text-foreground">
            {t("WhatsApp the studio")}
          </a>
        </ContactLine>
      )}
      {contact.address && <ContactLine icon={MapPin}>{contact.address}</ContactLine>}
      {contact.hours && <ContactLine icon={Clock3}>{contact.hours}</ContactLine>}
    </ul>
  );
}

export function StationFooter({
  name,
  text,
  navigation,
  extraLinks,
  socialLinks,
  showPoweredBy,
  copyright,
  contact,
  newsletter,
}: {
  name: string;
  text: string;
  navigation: NavLink[];
  extraLinks: NavLink[];
  socialLinks: SocialLink[];
  showPoweredBy: boolean;
  copyright: string;
  contact: SiteConfig["contactInfo"];
  newsletter: boolean;
}) {
  const t = useT();
  const menu = [...navigation.slice(0, 7), ...extraLinks];
  const hasContact = contact.email || contact.phone || contact.whatsapp || contact.address || contact.hours;
  return (
    <footer data-builder-id="footer" data-builder-label="Footer" className="relative mt-8 border-t border-border bg-surface/40">
      <div aria-hidden="true" className="absolute inset-x-0 -top-px h-px bg-linear-to-r from-transparent via-primary/60 to-transparent" />
      <div className="site-width mx-auto grid gap-8 px-4 py-12 sm:grid-cols-2 sm:px-8 lg:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        <div className="sm:col-span-2 lg:col-span-1">
          <p className="font-display text-2xl font-semibold tracking-tight">{name}</p>
          {text && <p className="mt-2 max-w-sm text-sm text-muted">{text}</p>}
          <Button asChild variant="secondary" size="sm" className="mt-4">
            <Link href="/listen">
              <Radio aria-hidden="true" /> {t("Listen live")}
            </Link>
          </Button>
        </div>
        {menu.length > 0 && (
          <nav aria-label={t("Footer")}>
            <p className="mb-3 text-xs font-medium tracking-[0.12em] text-muted uppercase">{t("Explore")}</p>
            <ul className="grid gap-2 text-sm text-muted">
              {menu.map((link) => (
                <li key={`${link.href}-${link.label}`}>
                  <SiteLink link={link} className="transition-colors hover:text-foreground" />
                </li>
              ))}
            </ul>
          </nav>
        )}
        {hasContact && (
          <div>
            <p className="mb-3 text-xs font-medium tracking-[0.12em] text-muted uppercase">{t("Get in touch")}</p>
            <ContactDetails contact={contact} />
          </div>
        )}
        {(socialLinks.length > 0 || newsletter) && (
          <div className="grid content-start gap-5">
            {socialLinks.length > 0 && (
              <div>
                <p className="mb-3 text-xs font-medium tracking-[0.12em] text-muted uppercase">{t("Follow")}</p>
                <ul className="grid content-start gap-2 text-sm text-muted">
                  {socialLinks.map((link) => (
                    <li key={link.url}>
                      <a href={link.url} rel="noopener noreferrer me" className="inline-flex items-center gap-2 transition-colors hover:text-foreground">
                        <BrandIcon platform={link.platform} className="size-4" /> {link.platform}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {newsletter && (
              <div>
                <p className="mb-3 text-xs font-medium tracking-[0.12em] text-muted uppercase">{t("Newsletter")}</p>
                <NewsletterForm stationName={name} />
              </div>
            )}
          </div>
        )}
      </div>
      <div className="border-t border-border">
        <div className="site-width mx-auto flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-muted sm:px-8">
          <p>{copyright || `© ${new Date().getFullYear()} ${name}`}</p>
          {showPoweredBy && (
            <p>
              {t("Powered by")}{" "}
              {productUrl ? (
                <a href={productUrl} rel="noopener" className="underline underline-offset-2 hover:text-foreground">
                  Auvyra
                </a>
              ) : (
                "Auvyra"
              )}
            </p>
          )}
        </div>
      </div>
    </footer>
  );
}
