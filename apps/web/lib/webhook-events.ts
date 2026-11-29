/** Shared with the settings screen, so it carries no server code. */
export const WEBHOOK_EVENTS = {
  "show.started": "A show starts",
  "live.started": "A live DJ goes on air",
  "post.published": "News or an article is published",
  "station.air": "The station goes off air, or comes back",
} as const;

export type WebhookEvent = keyof typeof WEBHOOK_EVENTS;

export const WEBHOOK_FORMATS = { discord: "Discord", json: "Other app (JSON)" } as const;
