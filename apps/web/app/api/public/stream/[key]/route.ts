import { guardedStream } from "@auvyra/azuracast";
import { getPlayerView } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientAddress } from "@/lib/rate-limit";
import { findPassThroughStream, siteIsHttps, takeListenerPlace } from "@/lib/stream-pass-through";
import { loadSystemConfig } from "@/lib/system-config";

export const dynamic = "force-dynamic";

const refuse = (status: number, message: string) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * The station's http stream, passed through for a listener on this https website (see
 * lib/stream-pass-through.ts). Only a stream the station offers right now can be asked for, by its
 * key, so this can't be used to fetch anything else.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!siteIsHttps()) return refuse(404, "Not found.");
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return refuse(404, "Not found.");
  const system = await loadSystemConfig(db, station.id);
  if (!system.streaming.passThrough) return refuse(404, "Not found.");
  const url = findPassThroughStream(await getPlayerView(station.id, false).catch(() => ({ state: "unavailable" as const })), key);
  if (!url) return refuse(404, "That stream isn't on air here.");

  const place = takeListenerPlace(await clientAddress());
  if (place === "full") return refuse(503, "Too many people are listening through this website right now. Try again in a minute.");
  if (place === "too-many-here") return refuse(429, "This address is already listening on several players. Stop one, then try again.");
  let upstream: Awaited<ReturnType<typeof guardedStream>>;
  try {
    upstream = await guardedStream(url, { allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS, signal: request.signal });
  } catch {
    place.release();
    return refuse(502, "The stream can't be reached just now.");
  }
  if (upstream.status !== 200) {
    await upstream.body.cancel().catch(() => undefined);
    place.release();
    return refuse(502, "The stream can't be reached just now.");
  }

  // The place is given back however the listening ends: they stop, or the stream does.
  const reader = upstream.body.getReader();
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

  const type = upstream.contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return new Response(body, {
    headers: {
      // Only audio is passed on, whatever the other server says it is.
      "Content-Type": type.startsWith("audio/") || type === "application/ogg" ? type : "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
