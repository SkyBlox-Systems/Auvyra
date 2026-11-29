import type { AzuraStation, CurrentSong } from "./schemas";

export interface StreamOption {
  label: string;
  url: string;
  bitrate: number | null;
  format: string | null;
  isDefault: boolean;
}

/** Every playable URL for a station, default first. These are streams, not metadata endpoints. */
export function getStreamOptions(station: AzuraStation): StreamOption[] {
  const options: StreamOption[] = station.mounts.map((mount) => ({
    label: mount.name ?? mount.path ?? "Stream",
    url: mount.url,
    bitrate: mount.bitrate,
    format: mount.format,
    isDefault: mount.is_default,
  }));
  for (const remote of station.remotes) {
    options.push({
      label: remote.name ?? "Relay",
      url: remote.url,
      bitrate: remote.bitrate,
      format: remote.format,
      isDefault: false,
    });
  }
  if (station.hls_enabled && station.hls_url) {
    options.push({
      label: "HLS",
      url: station.hls_url,
      bitrate: null,
      format: "hls",
      isDefault: station.hls_is_default,
    });
  }
  if (options.length === 0 && station.listen_url) {
    options.push({ label: "Stream", url: station.listen_url, bitrate: null, format: null, isDefault: true });
  }
  return options.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export interface PlaybackProgress {
  elapsed: number;
  remaining: number;
  duration: number;
  fraction: number;
}

/**
 * AzuraCast caches now-playing responses, so its `elapsed` value can be stale.
 * Its documentation recommends deriving progress from `played_at` instead.
 */
export function computeProgress(song: Pick<CurrentSong, "played_at" | "duration">, nowSeconds: number): PlaybackProgress {
  const duration = Math.max(0, Math.round(song.duration));
  const elapsed = Math.min(duration, Math.max(0, Math.round(nowSeconds - song.played_at)));
  return {
    elapsed,
    remaining: duration - elapsed,
    duration,
    fraction: duration === 0 ? 0 : elapsed / duration,
  };
}
