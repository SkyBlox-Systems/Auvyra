import type { AzuraListener } from "@auvyra/azuracast";

export interface Tally {
  key: string;
  label: string;
  value: number;
}

export interface ListenerPlace {
  /** Rounded to half a degree, about 50 km, so a dot marks a town and never a house. */
  lat: number;
  lon: number;
  label: string;
  listeners: number;
}

export interface ListenerInsights {
  total: number;
  /** How many listeners AzuraCast could place. Zero means it has no location database. */
  located: number;
  countries: Tally[];
  places: ListenerPlace[];
  devices: Tally[];
  apps: Tally[];
}

function countryName(value: string): string {
  if (!/^[A-Za-z]{2}$/.test(value)) return value;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(value.toUpperCase()) ?? value.toUpperCase();
  } catch {
    return value.toUpperCase();
  }
}

function tally(values: string[], label: (key: string) => string = (key) => key): Tally[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([key, value]) => ({ key, label: label(key), value })).toSorted((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

const PLAYERS = /vlc|winamp|foobar|mpv|itunes|sonos|kodi|lavf|ffmpeg|radio|tunein|exoplayer|androidx|stagefright|applecoremedia|alexa|echo|google.?home|chromecast|dalvik/i;

/** Phone, computer, or one of the many things that play a stream without a browser. */
function deviceKind(listener: AzuraListener): string {
  const { device, user_agent: agent } = listener;
  if (device?.is_mobile) return "Phones and tablets";
  if (device?.is_browser) return "Computers";
  if (agent && /iphone|ipad|android/i.test(agent)) return "Phones and tablets";
  if (agent && PLAYERS.test(agent)) return "Radio apps, speakers and players";
  if (agent && /mozilla/i.test(agent)) return "Computers";
  return "Radio apps, speakers and players";
}

/** Where listeners are and what they listen on. Bots are left out, and nothing here identifies a person. */
export function summarizeConnected(listeners: AzuraListener[]): ListenerInsights {
  const people = listeners.filter((listener) => !listener.device?.is_bot);
  const countries = tally(people.flatMap((listener) => listener.location?.country?.trim() || []), countryName);
  const places = new Map<string, ListenerPlace>();
  for (const { location } of people) {
    if (typeof location?.lat !== "number" || typeof location.lon !== "number") continue;
    if (location.lat === 0 && location.lon === 0) continue;
    const lat = Math.round(location.lat * 2) / 2;
    const lon = Math.round(location.lon * 2) / 2;
    const key = `${lat},${lon}`;
    const label = [location.city, location.country ? countryName(location.country) : null].filter(Boolean).join(", ") || "Unknown place";
    const place = places.get(key);
    if (place) place.listeners += 1;
    else places.set(key, { lat, lon, label, listeners: 1 });
  }
  return {
    total: people.length,
    located: people.filter((listener) => listener.location?.country).length,
    countries,
    places: [...places.values()].toSorted((a, b) => b.listeners - a.listeners),
    devices: tally(people.map(deviceKind)),
    apps: tally(people.flatMap((listener) => listener.device?.browser_family || listener.device?.client || [])).slice(0, 8),
  };
}
