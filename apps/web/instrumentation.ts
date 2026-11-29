import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // The demo sets itself up and resets hourly. It sends no email and never updates itself.
  if (process.env.AUVYRA_MODE === "demo") {
    const { startDemo } = await import("./lib/demo/reset");
    startDemo();
    if (process.env.DISABLE_LISTENER_SAMPLER === "true") return;
    const { startListenerSampler } = await import("./lib/listener-sampler");
    startListenerSampler();
    return;
  }
  if (process.env.DISABLE_LISTENER_SAMPLER === "true") return;
  const { startListenerSampler } = await import("./lib/listener-sampler");
  startListenerSampler();
  const { startEmailWorker } = await import("./lib/email-worker");
  startEmailWorker();
  const { startUpdateWorker } = await import("./lib/update-worker");
  startUpdateWorker();
  const { startBackupWorker } = await import("./lib/backup-worker");
  startBackupWorker();
  // The station's Discord bot, if it has one: it stays off until a token is saved under Integrations.
  const { startDiscordBot } = await import("./lib/discord-bot/runtime");
  startDiscordBot();
}

/** Server errors are noted in memory, scrubbed, for the dashboard's Get help page. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { noteError } = await import("./lib/recent-errors");
  noteError(error, `${request.method} ${context.routePath || request.path}`);
};
