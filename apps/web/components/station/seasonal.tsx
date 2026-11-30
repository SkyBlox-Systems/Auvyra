import "./seasonal.css";
import type { CSSProperties } from "react";
import { daysUntilChristmas, type SeasonalConfig } from "@/lib/seasonal";
import { getT } from "@/lib/i18n/server";

/** The same "random" number for the same flake every time, so the page renders identically on each request. */
function scatter(index: number, salt: number): number {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/** Falling snow, drawn with CSS alone. People who ask their device for less motion get none of it. */
export function Snow({ amount }: { amount: number }) {
  return (
    <div aria-hidden="true" data-season-snow className="season-snow">
      {Array.from({ length: amount }, (_, index) => {
        const size = 3 + Math.round(scatter(index, 1) * 5);
        const seconds = 9 + Math.round(scatter(index, 2) * 14);
        const style = {
          left: `${(scatter(index, 3) * 100).toFixed(2)}%`,
          width: size,
          height: size,
          opacity: (0.35 + scatter(index, 4) * 0.55).toFixed(2),
          animationDuration: `${seconds}s`,
          // A negative delay starts each flake part of the way down, so the sky is full from the first moment.
          animationDelay: `-${(scatter(index, 5) * seconds).toFixed(1)}s`,
          "--season-drift": `${Math.round((scatter(index, 6) - 0.5) * 120)}px`,
        } as CSSProperties;
        return <span key={index} style={style} />;
      })}
    </div>
  );
}

const BULBS = 64;

/** A string of fairy lights along the bottom of the header. */
export function Lights() {
  return (
    <div aria-hidden="true" data-season-lights className="season-lights">
      {Array.from({ length: BULBS }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}

/** The countdown and the owner's greeting share one strip, so the top of the page does not stack up. */
export async function SeasonBanner({ season, timezone, now = new Date() }: { season: SeasonalConfig; timezone: string; now?: Date }) {
  const t = await getT();
  const days = season.countdown ? daysUntilChristmas(now, timezone) : null;
  const greeting = season.greeting.enabled ? season.greeting.text : "";
  if (days === null && !greeting) return null;
  return (
    <p data-season-banner className="season-banner px-4 py-2 text-center text-sm font-medium">
      {days !== null && (
        <span>
          <span aria-hidden="true">🎄 </span>
          {days === 0 ? t("Merry Christmas!") : days === 1 ? t("It's Christmas Eve: 1 day until Christmas") : t("{days} days until Christmas", { days })}
        </span>
      )}
      {days !== null && greeting && <span aria-hidden="true" className="mx-2">·</span>}
      {greeting && <span>{greeting}</span>}
    </p>
  );
}
