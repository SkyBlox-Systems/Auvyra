import type { UserRole } from "@auvyra/database";

export const ROLE_PERMISSIONS = {
  owner: ["dashboard.view", "station.view", "onair.view", "content.write", "content.edit_any", "content.publish", "schedule.manage", "presenters.manage", "applications.review", "contact.review", "community.moderate", "community.manage", "radio.manage", "appearance.manage", "station.manage", "integrations.manage", "users.manage", "system.manage"],
  administrator: ["dashboard.view", "station.view", "onair.view", "content.write", "content.edit_any", "content.publish", "schedule.manage", "presenters.manage", "applications.review", "contact.review", "community.moderate", "community.manage", "radio.manage", "appearance.manage", "station.manage", "integrations.manage", "users.manage"],
  editor: ["dashboard.view", "station.view", "content.write", "content.edit_any", "content.publish", "community.moderate", "community.manage"],
  writer: ["dashboard.view", "content.write"],
  presenter: ["dashboard.view", "station.view", "onair.view", "community.moderate"],
  viewer: ["dashboard.view", "station.view"],
} as const satisfies Record<UserRole, readonly string[]>;

export type Permission = (typeof ROLE_PERMISSIONS)[UserRole][number];

export function can(role: UserRole, permission: Permission): boolean {
  return (ROLE_PERMISSIONS[role] as readonly Permission[]).includes(permission);
}

/** Only same-site dashboard paths and the broadcast desk, so `?next=` cannot become an open redirect. */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string") return "/dashboard";
  const isDashboardPath = /^\/dashboard(\/[A-Za-z0-9/_-]*)?$/.test(next) || next === "/desk";
  return isDashboardPath ? next : "/dashboard";
}
