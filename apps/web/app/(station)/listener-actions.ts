"use server";

import { demoLock } from "@/lib/demo/mode";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import type { FormResult } from "@/lib/forms";
import { getCurrentTrackLikes, likeCurrentTrack, listenerId, submitSongRequest, type LikeState } from "@/lib/listener-features";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { postChat } from "@/lib/services/chat";
import { castVote, enterCompetition, submitComment, submitShoutout, subscribe } from "@/lib/services/community";
import { loadSiteConfig } from "@/lib/site-config";
import { loadSystemConfig } from "@/lib/system-config";
import { translated } from "@/lib/i18n/server";

const WINDOW_MS = 15 * 60 * 1000;
// Without a trusted proxy every visitor shares one key, so that limit has to be looser.
const requestsPerVisitor = createRateLimiter({ limit: 3, windowMs: WINDOW_MS });
const requestsShared = createRateLimiter({ limit: 60, windowMs: WINDOW_MS });
const likes = createRateLimiter({ limit: 200, windowMs: WINDOW_MS });
const formsPerVisitor = createRateLimiter({ limit: 8, windowMs: WINDOW_MS });
const formsShared = createRateLimiter({ limit: 120, windowMs: WINDOW_MS });
const votes = createRateLimiter({ limit: 300, windowMs: WINDOW_MS });
const chatPerVisitor = createRateLimiter({ limit: 60, windowMs: WINDOW_MS });
const chatShared = createRateLimiter({ limit: 600, windowMs: WINDOW_MS });

const BUSY: FormResult = { ok: false, message: "That is a lot of messages. Please try again later." };
const UNAVAILABLE: FormResult = { ok: false, message: "This is not available right now." };

async function underFormLimit(): Promise<boolean> {
  const limiter = getEnv().TRUST_PROXY ? formsPerVisitor : formsShared;
  return limiter.consume(await clientAddress()).allowed;
}

async function currentStation() {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  return station ? { station, config: await loadSiteConfig(db, station.id) } : null;
}

async function votePollActionUntranslated(pollId: unknown, optionId: unknown) {
  const site = await currentStation();
  if (typeof pollId !== "string" || !site?.config.features.polls) return { ok: false, message: "This poll is not available." };
  if (!votes.consume(await clientAddress()).allowed) return { ok: false, message: "Please try again in a few minutes." };
  const voter = await listenerId(true);
  return castVote(await getDb(), site.station.id, pollId, optionId, voter!);
}

async function sendShoutoutActionUntranslated(input: unknown): Promise<FormResult> {
  if (!(await underFormLimit())) return BUSY;
  const site = await currentStation();
  if (!site?.config.features.shoutouts) return UNAVAILABLE;
  const db = await getDb();
  return submitShoutout(db, site.station.id, input, (await loadSystemConfig(db, site.station.id)).moderation);
}

async function sendChatActionUntranslated(input: unknown): Promise<FormResult> {
  const limiter = getEnv().TRUST_PROXY ? chatPerVisitor : chatShared;
  if (!limiter.consume(await clientAddress()).allowed) return BUSY;
  const site = await currentStation();
  if (!site?.config.features.chat) return UNAVAILABLE;
  const db = await getDb();
  const sender = await listenerId(true);
  return postChat(db, site.station.id, input, sender!, (await loadSystemConfig(db, site.station.id)).moderation);
}

async function sendCommentActionUntranslated(kind: "news" | "articles", id: string, input: unknown): Promise<FormResult> {
  if (!(await underFormLimit())) return BUSY;
  const site = await currentStation();
  if (!site?.config.features.comments || (kind !== "news" && kind !== "articles")) return UNAVAILABLE;
  const db = await getDb();
  return submitComment(db, site.station.id, { kind, id: String(id) }, input, (await loadSystemConfig(db, site.station.id)).moderation);
}

async function enterCompetitionActionUntranslated(id: string, input: unknown): Promise<FormResult> {
  if (!(await underFormLimit())) return BUSY;
  const site = await currentStation();
  if (!site?.config.features.competitions) return UNAVAILABLE;
  return enterCompetition(await getDb(), site.station.id, String(id), input);
}

async function subscribeActionUntranslated(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!(await underFormLimit())) return BUSY;
  const site = await currentStation();
  if (!site?.config.features.newsletter) return UNAVAILABLE;
  return subscribe(await getDb(), site.station, input);
}

async function requestSongActionUntranslated(requestId: unknown): Promise<{ ok: boolean; message: string }> {
  if (typeof requestId !== "string" || !/^[\w-]{1,64}$/.test(requestId)) return { ok: false, message: "That song cannot be requested." };
  const limiter = getEnv().TRUST_PROXY ? requestsPerVisitor : requestsShared;
  if (!limiter.consume(await clientAddress()).allowed) return { ok: false, message: "That is a lot of requests. Please try again later." };
  const site = await currentStation();
  if (!site?.config.features.requests) return { ok: false, message: "Requests are not available right now." };
  return submitSongRequest(site.station.id, requestId);
}

export async function likeTrackAction(): Promise<LikeState> {
  const site = await currentStation();
  if (!site?.config.features.likes) return { available: false, count: 0, liked: false };
  if (!likes.consume(await clientAddress()).allowed) return getCurrentTrackLikes(site.station.id);
  return likeCurrentTrack(site.station.id);
}

export async function votePollAction(pollId: unknown, optionId: unknown) {
  return translated(await votePollActionUntranslated(pollId, optionId));
}

export async function sendShoutoutAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return translated(await sendShoutoutActionUntranslated(input));
}

export async function sendChatAction(input: unknown): Promise<FormResult> {
  return translated(await sendChatActionUntranslated(input));
}

export async function sendCommentAction(kind: "news" | "articles", id: string, input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return translated(await sendCommentActionUntranslated(kind, id, input));
}

export async function enterCompetitionAction(id: string, input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return translated(await enterCompetitionActionUntranslated(id, input));
}

export async function subscribeAction(input: unknown): Promise<FormResult> {
  return translated(await subscribeActionUntranslated(input));
}

export async function requestSongAction(requestId: unknown): Promise<{ ok: boolean; message: string }> {
  return translated(await requestSongActionUntranslated(requestId));
}
