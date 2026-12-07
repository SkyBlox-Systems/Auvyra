/** What a station's promotions can hold. Shared by the dashboard's form and the server; auvyra.org checks the same. */
export const MOST_POSTS = 10;
export const MOST_GALLERY = 6;
export const MOST_POST_PICTURES = 4;
export const MOST_GENRES = 5;
export const MOST_SOCIALS = 8;

/** The social networks a station can link to, and the addresses each one uses. */
export const SOCIAL_NETWORKS = {
  discord: { label: "Discord", hosts: ["discord.gg", "discord.com"] },
  instagram: { label: "Instagram", hosts: ["instagram.com"] },
  facebook: { label: "Facebook", hosts: ["facebook.com"] },
  x: { label: "X", hosts: ["x.com", "twitter.com"] },
  bluesky: { label: "Bluesky", hosts: ["bsky.app"] },
  threads: { label: "Threads", hosts: ["threads.net", "threads.com"] },
  tiktok: { label: "TikTok", hosts: ["tiktok.com"] },
  youtube: { label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  twitch: { label: "Twitch", hosts: ["twitch.tv"] },
  soundcloud: { label: "SoundCloud", hosts: ["soundcloud.com"] },
  mixcloud: { label: "Mixcloud", hosts: ["mixcloud.com"] },
} as const;
export type SocialNetwork = keyof typeof SOCIAL_NETWORKS;

export const POST_KINDS = { event: "Event", offer: "Offer", news: "News" } as const;
export type PostKind = keyof typeof POST_KINDS;
