import { NextResponse } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getOnAir } from "@/lib/public-site";
import { readRadio } from "@/lib/services/radio";
import { shoutoutData } from "@/lib/services/community";
import type { StudioFeed, StudioList } from "@/lib/studio";

export const dynamic = "force-dynamic";

const SHOWN = 12;

export async function GET() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.moderate")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const db = await getDb();
  const stationId = station.id;
  const [onAir, radio, pending, approved] = await Promise.all([
    getOnAir(stationId),
    readRadio(stationId, async (client, id) => ({ requests: await client.getRequests(id), queue: await client.getQueue(id) })),
    db.records.list({ stationId, kind: "shoutout", status: "pending" }, { perPage: SHOWN }),
    db.records.list({ stationId, kind: "shoutout", status: "approved" }, { perPage: SHOWN }),
  ]);

  const requests: StudioList =
    radio.state === "ok"
      ? {
          state: "ok",
          items: radio.data.requests
            .filter((item) => !item.played_at)
            .slice(0, SHOWN)
            .map((item) => {
              const track = item.track ?? item.song;
              return { id: String(item.id), title: track?.title || track?.text || "Unknown track", artist: track?.artist ?? "" };
            }),
        }
      : { state: radio.state };

  const queue: StudioList =
    radio.state === "ok"
      ? {
          state: "ok",
          items: radio.data.queue.slice(0, SHOWN).map((item) => ({ id: String(item.id), title: item.song?.title || item.song?.text || "Unknown track", artist: item.song?.artist ?? "" })),
        }
      : { state: radio.state };

  const feed: StudioFeed = {
    timezone: station.timezone,
    current: onAir.current ? { name: onAir.current.name, endsAt: onAir.current.endsAt.toISOString() } : null,
    next: onAir.upcoming[0] ? { name: onAir.upcoming[0].name, startsAt: onAir.upcoming[0].startsAt.toISOString() } : null,
    requests,
    queue,
    shoutouts: [...pending.items, ...approved.items].flatMap((record) => {
      const data = shoutoutData(record);
      return data ? [{ id: record.id, name: data.name, message: data.message, status: record.status, createdAt: record.createdAt.toISOString() }] : [];
    }),
  };

  return NextResponse.json(feed, { headers: { "Cache-Control": "private, no-store" } });
}
