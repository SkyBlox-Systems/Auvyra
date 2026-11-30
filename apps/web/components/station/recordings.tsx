import { formatDate } from "@/lib/format";
import type { Recording } from "@/lib/services/listen-again";
import { translator, type Translate } from "@/lib/i18n/languages";
import { getI18n } from "@/lib/i18n/server";

export function lengthText(seconds: number, t: Translate = translator({})): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours === 0) return t("{minutes} min", { minutes: Math.max(1, minutes) });
  return minutes === 0 ? t("{hours} hr", { hours }) : t("{hours} hr {minutes} min", { hours, minutes });
}

const timeOfDay = (iso: string, zone: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone });

/** Recordings of live shows, each with a player. `showTitle` is left off on a show's own page. */
export async function RecordingList({ recordings, timezone, showTitle = true }: { recordings: Recording[]; timezone: string; showTitle?: boolean }) {
  const { t, language } = await getI18n();
  return (
    <ol className="grid gap-3">
      {recordings.map((recording) => (
        <li key={recording.id} className="site-card grid gap-2 rounded-lg border border-border bg-surface p-4">
          {showTitle && (
            <h3 className="font-medium">
              {recording.show ? (
                <a href={`/shows/${recording.show.slug}`} className="underline-offset-4 hover:underline">
                  {recording.title}
                </a>
              ) : (
                t("Live with {name}", { name: recording.host?.name ?? "" })
              )}
            </h3>
          )}
          <p className="text-xs text-muted tabular-nums">
            {formatDate(new Date(recording.startedAt), timezone, language)}, {timeOfDay(recording.startedAt, timezone)} · {lengthText(recording.seconds, t)}
            {recording.host && recording.show && (
              <>
                {` · ${t("with")} `}
                {recording.host.slug ? (
                  <a href={`/presenters/${recording.host.slug}`} className="underline-offset-4 hover:underline">
                    {recording.host.name}
                  </a>
                ) : (
                  recording.host.name
                )}
              </>
            )}
          </p>
          <audio controls preload="none" src={`/api/public/recordings/${recording.id}`} className="w-full" aria-label={t("Play {title}, {date}", { title: recording.show ? recording.title : t("Live with {name}", { name: recording.host?.name ?? "" }), date: formatDate(new Date(recording.startedAt), timezone, language) })} />
        </li>
      ))}
    </ol>
  );
}
