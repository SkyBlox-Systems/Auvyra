import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PresenterForm } from "@/components/dashboard/presenter-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { loadDjNames } from "@/lib/services/live-host";

export const metadata: Metadata = { title: "Edit presenter" };

export default async function EditPresenterPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "presenters.manage")) return <Forbidden />;

  const db = await getDb();
  const presenter = await db.presenters.findById((await params).id);
  if (presenter?.stationId !== station.id) notFound();
  const [{ items: shows }, { items: users }, djNames] = await Promise.all([
    db.shows.list({ stationId: station.id, presenterId: presenter.id }, { perPage: 50 }),
    db.users.list({ perPage: 100 }),
    loadDjNames(db, station.id),
  ]);

  return (
    <>
      <PageHeader title={presenter.name} />
      <PresenterForm
        accounts={users.filter((account) => account.status === "active").map(({ id, name }) => ({ id, name }))}
        initial={{
          id: presenter.id,
          name: presenter.name,
          photoUrl: presenter.photoUrl ?? "",
          bio: presenter.bio,
          socialLinks: presenter.socialLinks,
          status: presenter.status,
          userId: presenter.userId ?? "",
          djNames: (djNames[presenter.id] ?? []).join(", "),
        }}
      />
      <section className="mt-8 max-w-2xl">
        <h2 className="text-sm font-medium">Shows</h2>
        {shows.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Not assigned to any shows yet.</p>
        ) : (
          <ul className="mt-2 grid gap-1">
            {shows.map((show) => (
              <li key={show.id}>
                <Link href={`/dashboard/schedule/${show.id}`} className="text-sm text-secondary underline-offset-2 hover:underline">
                  {show.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
