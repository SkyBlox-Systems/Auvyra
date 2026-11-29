import "server-only";
import { AzuraCastError, BACKEND_ACTIONS, type AzuraCastClient, type BackendAction } from "@auvyra/azuracast";
import type { User } from "@auvyra/database";
import { can } from "../auth/permissions";
import { connectStation, errorMessage } from "../azuracast";
import type { FormResult } from "../forms";

export type RadioView<T> =
  | { state: "not_configured" }
  | { state: "no_key" }
  | { state: "denied" }
  | { state: "error"; message: string }
  | { state: "ok"; data: T };

/** Reads a management endpoint, which unlike now-playing data always needs an API key. */
export async function readRadio<T>(stationId: string, read: (client: AzuraCastClient, station: number) => Promise<T>): Promise<RadioView<T>> {
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { state: "not_configured" };
    if (!connection.hasApiKey) return { state: "no_key" };
    return { state: "ok", data: await read(connection.client, connection.config.stationId) };
  } catch (error) {
    if (error instanceof AzuraCastError && error.code === "unauthorized") return { state: "denied" };
    return { state: "error", message: errorMessage(error) };
  }
}

async function writeRadio(user: User, stationId: string, write: (client: AzuraCastClient, station: number) => Promise<void>): Promise<FormResult> {
  if (!can(user.role, "radio.manage")) return { ok: false, message: "You do not have permission to control the station." };
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { ok: false, message: "AzuraCast is not connected." };
    await write(connection.client, connection.config.stationId);
    return { ok: true };
  } catch (error) {
    if (error instanceof AzuraCastError && error.code === "unauthorized") {
      return { ok: false, message: "Your API key does not have permission to do that in AzuraCast." };
    }
    return { ok: false, message: errorMessage(error) };
  }
}

export function controlStation(user: User, stationId: string, action: unknown): Promise<FormResult> {
  if (action === "restart-all") return writeRadio(user, stationId, (client, station) => client.restartStation(station));
  if (!BACKEND_ACTIONS.includes(action as BackendAction)) return Promise.resolve({ ok: false, message: "Unknown action." });
  return writeRadio(user, stationId, (client, station) => client.controlBackend(station, action as BackendAction));
}

export const togglePlaylist = (user: User, stationId: string, id: number) =>
  writeRadio(user, stationId, (client, station) => client.togglePlaylist(station, Number(id)));

export const removeQueueItem = (user: User, stationId: string, id: number) =>
  writeRadio(user, stationId, (client, station) => client.removeFromQueue(station, Number(id)));

export const removeRequest = (user: User, stationId: string, id: number) =>
  writeRadio(user, stationId, (client, station) => client.removeRequest(station, Number(id)));

export const clearRequests = (user: User, stationId: string) =>
  writeRadio(user, stationId, (client, station) => client.clearRequests(station));
