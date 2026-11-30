import { Button, Card } from "@auvyra/ui";
import { Download, Heart, Mic2, Music, Radio, Settings, ShieldAlert, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChangePasswordForm, DeleteAccountForm, ProfileForm, ReminderButton, RemoveFavoriteButton, SignOutButton } from "@/components/station/account-forms";
import { EmptyNote, PageBody, PageHero, RailSection } from "@/components/station/sections";
import { getCurrentListener } from "@/lib/listener-session";
import { getPublicSite } from "@/lib/public-site";
import { listFavorites, type Favorite, type FavoriteType } from "@/lib/services/accounts";
import { isEmailReady } from "@/lib/services/email";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Your account"), robots: { index: false } };
}

const GROUPS: { type: FavoriteType; title: string; icon: LucideIcon; empty: string }[] = [
  { type: "track", title: "Tracks you liked", icon: Music, empty: "Like a track while it plays, and it is saved here." },
  { type: "show", title: "Your shows", icon: Radio, empty: "Save a show from its page." },
  { type: "presenter", title: "Your presenters", icon: Mic2, empty: "Save a presenter from their page." },
];

function FavoriteRow({ favorite, remindable }: { favorite: Favorite; remindable: boolean }) {
  const content = (
    <>
      <span className="block truncate font-medium">{favorite.title}</span>
      {favorite.note && <span className="block truncate text-xs text-muted">{favorite.note}</span>}
    </>
  );
  return (
    <div className="site-card flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2">
      {favorite.href ? (
        <Link href={favorite.href} className="min-w-0 flex-1 hover:text-secondary">
          {content}
        </Link>
      ) : (
        <div className="min-w-0 flex-1">{content}</div>
      )}
      {favorite.type === "show" && remindable && <ReminderButton showId={favorite.targetId} initial={favorite.remind} compact />}
      <RemoveFavoriteButton type={favorite.type} id={favorite.targetId} title={favorite.title} />
    </div>
  );
}

export default async function AccountPage() {
  const t = await getT();
  const { db, station, config } = await getPublicSite();
  if (!config.features.accounts) notFound();
  const listener = await getCurrentListener();
  if (!listener) redirect("/account/sign-in");
  const [favorites, remindable] = await Promise.all([listFavorites(db, station.id, listener.id), isEmailReady(db, station.id)]);

  return (
    <>
      <PageHero eyebrow={station.name} title={t("Hello, {name}", { name: listener.name })} description={t("Signed in as {email}.", { email: listener.email })} />
      <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="site-stack min-w-0 content-start">
          {GROUPS.map(({ type, title, icon, empty }) => {
            const items = favorites.filter((favorite) => favorite.type === type);
            return (
              <RailSection key={type} title={title} icon={icon}>
                {items.length === 0 ? (
                  <EmptyNote>{empty}</EmptyNote>
                ) : (
                  <ul className="grid gap-1.5 sm:grid-cols-2">
                    {items.map((favorite) => (
                      <li key={favorite.targetId}>
                        <FavoriteRow favorite={favorite} remindable={remindable} />
                      </li>
                    ))}
                  </ul>
                )}
              </RailSection>
            );
          })}
        </div>
        <div className="site-stack content-start">
          <RailSection title="Your details" icon={Settings}>
            <Card className="grid gap-5 p-4">
              <ProfileForm name={listener.name} />
              <ChangePasswordForm />
            </Card>
          </RailSection>
          <RailSection title="Your data" icon={Heart}>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="secondary">
                <a href="/api/account/export" download>
                  <Download aria-hidden="true" /> {t("Download my data")}
                </a>
              </Button>
              <SignOutButton />
            </div>
          </RailSection>
          <RailSection title="Delete your account" icon={ShieldAlert}>
            <Card className="p-4">
              <DeleteAccountForm />
            </Card>
          </RailSection>
        </div>
      </PageBody>
    </>
  );
}
