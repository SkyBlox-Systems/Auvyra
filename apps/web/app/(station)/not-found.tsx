import { Button } from "@auvyra/ui";
import { Radio } from "lucide-react";
import Link from "next/link";
import { PageHero } from "@/components/station/sections";

export default function StationNotFound() {
  return (
    <PageHero eyebrow="404" title="We could not find that page." description="It may have moved, or the link may be out of date.">
      <div className="mt-6 flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/listen">
            <Radio aria-hidden="true" /> Listen live
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/">Back to the homepage</Link>
        </Button>
      </div>
    </PageHero>
  );
}
