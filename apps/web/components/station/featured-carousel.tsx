"use client";

import { cn } from "@auvyra/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useT } from "@/components/station/i18n";

const ADVANCE_MS = 7000;

export interface FeaturedSlide {
  id: string;
  href: string;
  title: string;
  imageUrl: string;
  label: string;
}

export function FeaturedCarousel({ slides }: { slides: FeaturedSlide[] }) {
  const t = useT();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const slide = slides[active] ?? slides[0];

  useEffect(() => {
    if (paused || slides.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setActive((current) => (current + 1) % slides.length), ADVANCE_MS);
    return () => clearInterval(timer);
  }, [paused, slides.length]);

  if (!slide) return null;

  return (
    <div
      className="relative aspect-[16/9] overflow-hidden site-card rounded-lg border border-border bg-surface sm:aspect-[21/9]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {slides.map((item, index) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={item.id}
          src={item.imageUrl}
          alt=""
          loading={index === 0 ? "eager" : "lazy"}
          className={cn("absolute inset-0 size-full object-cover transition-opacity duration-700", index === active ? "opacity-100" : "opacity-0")}
        />
      ))}
      <Link href={slide.href} className="group absolute inset-0 flex flex-col justify-end bg-linear-to-t from-black/85 via-black/30 to-transparent p-4 sm:p-6">
        <span className="text-xs font-medium tracking-[0.12em] text-white/80 uppercase">{slide.label}</span>
        <span className="mt-1 line-clamp-2 font-display text-xl font-semibold tracking-tight text-white group-hover:underline sm:text-3xl">{slide.title}</span>
      </Link>
      {slides.length > 1 && (
        <div className="absolute right-3 bottom-3 flex gap-1">
          {slides.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={t("Show story {number} of {total}", { number: index + 1, total: slides.length })}
              aria-current={index === active ? "true" : undefined}
              onClick={() => setActive(index)}
              className="group/dot grid h-6 w-7 place-items-center"
            >
              <span className={cn("block h-1 w-full rounded-full transition-colors", index === active ? "bg-white" : "bg-white/40 group-hover/dot:bg-white/70")} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
