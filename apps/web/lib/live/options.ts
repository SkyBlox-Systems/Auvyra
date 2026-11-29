import { z } from "zod";

// The settings form and the desk run in the browser, so this file imports nothing from the server.

/** What an owner can change about the broadcast desk, for every presenter at the station. */
export const deskOptionsSchema = z.object({
  /** The parts of the desk. A part switched off is not drawn, and its sound source is never opened. */
  secondMic: z.boolean().default(true),
  computerSound: z.boolean().default(true),
  decks: z.boolean().default(true),
  jingles: z.boolean().default(true),
  recording: z.boolean().default(true),
  stationPanel: z.boolean().default(true),
  /** Kilobits a second every presenter broadcasts at. Zero lets each presenter choose. */
  bitrate: z.union([z.literal(0), z.literal(128), z.literal(192), z.literal(256), z.literal(320)]).default(0),
  /** Whether listeners see the track playing on the decks: each presenter's choice, or the station's. */
  trackNames: z.enum(["choose", "always", "never"]).default("choose"),
  /** The desk in the station's own colours and logo, not Auvyra's. */
  branding: z.boolean().default(true),
  /** A note at the top of every presenter's desk: house rules, the studio phone number. */
  notice: z.string().trim().max(300).default(""),
});

export type DeskOptions = z.infer<typeof deskOptionsSchema>;

export const DESK_PARTS = [
  ["secondMic", "A second microphone", "For a guest or a co-presenter."],
  ["computerSound", "This computer's sound", "Lets presenters send whatever their computer plays."],
  ["decks", "Decks", "Two music players with a crossfader and automix."],
  ["jingles", "Jingle pads", "Twelve pads for idents and sound effects."],
  ["recording", "Recording", "Presenters can keep an MP3 of their show."],
  ["stationPanel", "Station panel", "Now playing, listeners, requests, shoutouts and chat beside the desk."],
] as const satisfies readonly (readonly [keyof DeskOptions, string, string])[];
