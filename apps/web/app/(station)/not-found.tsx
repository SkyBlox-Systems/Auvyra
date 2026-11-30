import { Button } from "@auvyra/ui";
import { Radio } from "lucide-react";
import Link from "next/link";
import { PageHero } from "@/components/station/sections";
import { getT } from "@/lib/i18n/server";

export default async function StationNotFound() {
  const t = await getT();
  return (
    <PageHero eyebrow="404" title="We could not find that page." description="It may have moved, or the link may be out of date.">
      <div className="mt-6 flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/listen">
            <Radio aria-hidden="true" /> {t("Listen live")}
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/">{t("Back to the homepage")}</Link>
        </Button>
      </div>
    </PageHero>
  );
}
