"use server";

import { demoLock, isDemo } from "@/lib/demo/mode";
import { getStreamOptions, type StreamOption } from "@auvyra/azuracast";
import { webUrlSchema } from "@auvyra/database";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { clearNowPlayingCache, azuraCastConfigSchema, createClient, errorMessage, openApiKey, sealApiKey } from "@/lib/azuracast";
import { getDb } from "@/lib/db";

export interface StationOption {
  id: number;
  name: string;
  shortcode: string;
  streams: StreamOption[];
}

export type TestResult =
  | { ok: false; message: string }
  | { ok: true; apiKey: "valid" | "invalid" | "not_provided"; stations: StationOption[] };

/**
 * Finds the key to use for a request. A stored key is only reused for the host
 * it was saved with: otherwise anyone able to edit this form could point the
 * URL at a server they control and receive the stored key.
 */
async function resolveApiKey(stationId: string, baseUrl: string, submitted: string): Promise<string | null> {
  if (submitted) return submitted;
  const db = await getDb();
  const integration = await db.integrations.find(stationId, "azuracast");
  if (!integration) return null;
  const saved = azuraCastConfigSchema.safeParse(integration.config).data;
  if (!saved || new URL(saved.baseUrl).host !== new URL(baseUrl).host) return null;
  return openApiKey(integration);
}

function hostIsParseable(value: string): boolean {
  return URL.canParse(value);
}

export async function testConnection(baseUrl: string, apiKey: string): Promise<TestResult> {
  const locked = await demoLock();
  if (locked) return locked;
  await requirePermission("integrations.manage");
  if (!hostIsParseable(baseUrl)) return { ok: false, message: "Enter a full URL, such as https://radio.example.com." };

  const { station } = await getDashboardContext();
  try {
    const client = createClient(baseUrl, await resolveApiKey(station.id, baseUrl, apiKey.trim()));
    const report = await client.testConnection();
    return {
      ok: true,
      apiKey: report.apiKey,
      stations: report.stations.map((item) => ({
        id: item.id,
        name: item.name,
        shortcode: item.shortcode,
        streams: getStreamOptions(item),
      })),
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

const saveSchema = z.object({
  baseUrl: z.string().min(1),
  apiKey: z.string().max(512),
  azuracastStationId: z.number().int().positive(),
  streamUrl: webUrlSchema.nullable(),
});

export async function saveConnection(input: z.input<typeof saveSchema>): Promise<{ ok: boolean; message: string }> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success || !hostIsParseable(parsed.data.baseUrl)) {
    return { ok: false, message: "Check the connection details and try again." };
  }

  const { station } = await getDashboardContext();
  const { baseUrl, azuracastStationId, streamUrl } = parsed.data;
  const db = await getDb();
  try {
    const apiKey = await resolveApiKey(station.id, baseUrl, parsed.data.apiKey.trim());
    const client = createClient(baseUrl, apiKey);
    const remote = await client.getStation(azuracastStationId);

    await db.integrations.upsert({
      stationId: station.id,
      type: "azuracast",
      config: {
        baseUrl,
        stationId: remote.id,
        stationName: remote.name,
        stationShortcode: remote.shortcode,
        streamUrl,
      },
      secret: apiKey ? sealApiKey(apiKey, station.id) : null,
      status: "connected",
      lastCheckedAt: new Date(),
    });
    await db.activityLogs.record({
      stationId: station.id,
      actorId: user.id,
      action: "integration.azuracast.saved",
      entityType: "integration",
      summary: `${user.name} connected AzuraCast station ${remote.name}`,
    });
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
  clearNowPlayingCache(station.id);
  revalidatePath("/dashboard", "layout");
  return { ok: true, message: "AzuraCast connected." };
}

export async function disconnect(): Promise<void> {
  if (isDemo()) return;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  const db = await getDb();
  const integration = await db.integrations.find(station.id, "azuracast");
  if (!integration) return;
  await db.integrations.delete(integration.id);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "integration.azuracast.removed",
    entityType: "integration",
    summary: `${user.name} disconnected AzuraCast`,
  });
  clearNowPlayingCache(station.id);
  revalidatePath("/dashboard", "layout");
}
