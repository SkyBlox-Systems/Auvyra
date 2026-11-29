import { Button, Card } from "@auvyra/ui";
import { Mail, MapPin, Radio, Share2 } from "lucide-react";
import Link from "next/link";
import { PageBlocks } from "@/components/station/blocks";
import { BrandIcon } from "@/components/station/brand-icon";
import { ContactForm } from "@/components/station/contact-form";
import { PageBody, PageHero, RailSection } from "@/components/station/sections";
import { ContactDetails } from "@/components/station/station-chrome";
import { getPublicSite, pageMetadata, sitePage } from "@/lib/public-site";

export const generateMetadata = pageMetadata("contact", "Contact");

export default async function ContactPage() {
  const { station, config } = await getPublicSite();
  const settings = sitePage(config, "contact");
  const { contactInfo } = config;
  const hasDetails = contactInfo.email || contactInfo.phone || contactInfo.whatsapp || contactInfo.address || contactInfo.hours;

  return (
    <>
      <PageHero eyebrow={station.name} title={settings.title || "Contact"} description={settings.description || "Send the team a message."} />
      <PageBlocks blocks={settings.blocks} place="above" />
      <PageBody className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <RailSection title="Your message" icon={Mail}>
          <Card className="p-5 sm:p-6">
            <ContactForm />
          </Card>
        </RailSection>
        <div className="site-stack content-start">
          {hasDetails && (
            <RailSection title="Reach the studio" icon={MapPin}>
              <ContactDetails contact={contactInfo} />
            </RailSection>
          )}
          {station.socialLinks.length > 0 && (
            <RailSection title="Find us" icon={Share2}>
              <ul className="grid gap-2">
                {station.socialLinks.map((link) => (
                  <li key={link.url}>
                    <Button asChild variant="secondary" className="w-full justify-between">
                      <a href={link.url} rel="noopener noreferrer me">
                        {link.platform} <BrandIcon platform={link.platform} className="size-4" />
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
            </RailSection>
          )}
          <RailSection title="While you are here" icon={Radio}>
            <Button asChild className="w-full">
              <Link href="/listen">
                <Radio aria-hidden="true" /> Listen live
              </Link>
            </Button>
          </RailSection>
        </div>
      </PageBody>
      <PageBlocks blocks={settings.blocks} />
    </>
  );
}
