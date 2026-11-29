import "server-only";
import type { Station, User } from "@auvyra/database";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "../db";
import { mustSetUpTwoFactor } from "../services/two-factor";
import { STATION_COOKIE } from "./constants";
import { can, type Permission } from "./permissions";
import { getCurrentUser } from "./session";

export class ForbiddenError extends Error {
  constructor() {
    super("You do not have permission to do that.");
    this.name = "ForbiddenError";
  }
}

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Once per request: whether the team rule is still waiting for this person to set up two-factor sign-in. */
const awaitingTwoFactor = cache(async (userId: string) => mustSetUpTwoFactor(await getDb(), { id: userId }));

/** For server actions and API routes, where the caller decides how to report failure. */
export async function requirePermission(permission: Permission): Promise<User> {
  const user = await requireUser();
  if (await awaitingTwoFactor(user.id)) throw new ForbiddenError();
  if (!can(user.role, permission)) throw new ForbiddenError();
  return user;
}

export interface DashboardContext {
  user: User;
  station: Station;
  stations: Station[];
}

export const getDashboardContext = cache(async (): Promise<DashboardContext> => {
  const user = await requireUser();
  // Outside the dashboard, so the setup page can never send someone round in a loop.
  if (await awaitingTwoFactor(user.id)) redirect("/login/setup-two-factor");
  const db = await getDb();
  let { items: stations } = await db.stations.list({ perPage: 100 });
  if (stations.length === 0) {
    stations = [await db.stations.create({ name: "My Station", slug: "my-station" })];
  }
  const selected = (await cookies()).get(STATION_COOKIE)?.value;
  const station = stations.find((candidate) => candidate.id === selected) ?? stations[0]!;
  return { user, station, stations };
});
