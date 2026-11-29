/** What the Studio screen polls for. Only what a presenter reads on air, nothing about listeners. */
export type StudioList = { state: "ok"; items: { id: string; title: string; artist: string }[] } | { state: "not_configured" | "no_key" | "denied" | "error" };

export interface StudioShoutout {
  id: string;
  name: string;
  message: string;
  status: string;
  createdAt: string;
}

export interface StudioFeed {
  timezone: string;
  current: { name: string; endsAt: string } | null;
  next: { name: string; startsAt: string } | null;
  requests: StudioList;
  queue: StudioList;
  shoutouts: StudioShoutout[];
}
