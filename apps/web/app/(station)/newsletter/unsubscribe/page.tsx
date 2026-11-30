import { Card } from "@auvyra/ui";
import type { Metadata } from "next";
import { NewsletterLinkButton } from "@/components/station/newsletter-link";
import { PageBody, PageHero } from "@/components/station/sections";
import { getPublicSite, queryText, type SearchParams } from "@/lib/public-site";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Unsubscribe"), robots: { index: false } };
}

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getT();
  const { station } = await getPublicSite();
  const params = await searchParams;

  return (
    <>
      <PageHero eyebrow={station.name} title="Unsubscribe" description={`Stop getting emails from ${station.name}. We will delete your address.`} />
      <PageBody className="max-w-xl">
        <Card className="p-5">
          <NewsletterLinkButton action="unsubscribe" id={queryText(params.id, 40)} token={queryText(params.token, 100)} label={t("Unsubscribe me")} />
        </Card>
      </PageBody>
    </>
  );
}
