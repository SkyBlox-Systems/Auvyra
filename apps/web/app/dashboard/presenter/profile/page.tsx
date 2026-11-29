import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PresenterProfileForm } from "@/components/dashboard/presenter-profile-form";
import { Forbidden } from "@/components/dashboard/states";
import { PageHeader } from "@/components/dashboard/ui";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { findLinkedPresenter } from "@/lib/services/presenters";

export const metadata: Metadata = { title: "Your profile" };

export default async function PresenterProfilePage() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "onair.view")) return <Forbidden />;
  const presenter = await findLinkedPresenter(await getDb(), station.id, user.id);
  if (!presenter) notFound();

  return (
    <>
      <PageHeader title="Your public profile" description="What listeners see on your presenter page." />
      <PresenterProfileForm initial={{ photoUrl: presenter.photoUrl ?? "", bio: presenter.bio, socialLinks: presenter.socialLinks }} />
    </>
  );
}
