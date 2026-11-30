import { getDb } from "@/lib/db";
import { clientAddress } from "@/lib/rate-limit";
import { openPublicRecording } from "@/lib/services/listen-again";
import { loadSiteConfig } from "@/lib/site-config";
import { takeListenerPlace } from "@/lib/stream-pass-through";

export const dynamic = "force-dynamic";

const refuse = (status: number, message: string) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * A Listen again recording, passed through from AzuraCast so its API key stays on the server. A
 * listener's Range header goes along, so they can skip through it. Only a recording listed on
 * Listen again can be played: one that's hidden, or from a station with the feature off, can't.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return refuse(404, "Not found.");
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station || !(await loadSiteConfig(db, station.id)).features.listenAgain) return refuse(404, "Not found.");

  // Shares the limits of passing the live stream through: in all, and from one address.
  const place = takeListenerPlace(await clientAddress());
  if (place === "full") return refuse(503, "Too many people are listening through this website right now. Try again in a minute.");
  if (place === "too-many-here") return refuse(429, "This address is already playing several things. Stop one, then try again.");

  let opened: Awaited<ReturnType<typeof openPublicRecording>>;
  try {
    opened = await openPublicRecording(db, station.id, id, { range: request.headers.get("range"), signal: request.signal });
  } catch {
    place.release();
    return refuse(502, "The recording can't be reached just now. Try again shortly.");
  }
  if (!opened) {
    place.release();
    return refuse(404, "That recording isn't available.");
  }

  const { recording, audio } = opened;
  const reader = audio.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          place.release();
          controller.close();
        } else controller.enqueue(value);
      } catch (error) {
        place.release();
        controller.error(error);
      }
    },
    async cancel(reason) {
      place.release();
      await reader.cancel(reason).catch(() => undefined);
    },
  });
  request.signal.addEventListener("abort", () => place.release(), { once: true });

  const upstreamType = audio.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  const headers = new Headers({
    "Content-Type": upstreamType.startsWith("audio/") ? upstreamType : recording.mimeType,
    "Content-Disposition": `inline; filename="recording-${recording.id}.${recording.mimeType === "audio/mpeg" ? "mp3" : (recording.mimeType.split("/")[1] ?? "audio")}"`,
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": audio.acceptRanges === "bytes" ? "bytes" : "none",
  });
  if (audio.contentLength && /^\d+$/.test(audio.contentLength)) headers.set("Content-Length", audio.contentLength);
  if (audio.status === 206 && audio.contentRange) headers.set("Content-Range", audio.contentRange);
  return new Response(body, { status: audio.status, headers });
}
