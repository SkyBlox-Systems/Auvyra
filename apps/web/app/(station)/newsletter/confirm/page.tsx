import { Card } from "@auvyra/ui";
import type { Metadata } from "next";
import { NewsletterLinkButton } from "@/components/station/newsletter-link";
import { PageBody, PageHero } from "@/components/station/sections";
import { getPublicSite, queryText, type SearchParams } from "@/lib/public-site";

export const metadata: Metadata = { title: "Confirm your sign-up", robots: { index: false } };

export default async function ConfirmNewsletterPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { station } = await getPublicSite();
  const params = await searchParams;

  return (
    <>
      <PageHero eyebrow={station.name} title="Confirm your sign-up" description={`Start getting emails from ${station.name}.`} />
      <PageBody className="max-w-xl">
        <Card className="p-5">
          <NewsletterLinkButton action="confirm" id={queryText(params.id, 40)} token={queryText(params.token, 100)} label="Confirm my sign-up" />
        </Card>
      </PageBody>
    </>
  );
}
