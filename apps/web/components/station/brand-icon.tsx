import { ArrowUpRight } from "lucide-react";
import { SOCIAL_ICONS } from "@/lib/social-icons";

/** A network's own mark. Anything Auvyra has no mark for gets a plain arrow. */
export function BrandIcon({ platform, className }: { platform: string; className?: string }) {
  const path = SOCIAL_ICONS[platform.toLowerCase()];
  if (!path) return <ArrowUpRight className={className} aria-hidden="true" />;
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d={path} />
    </svg>
  );
}
