FROM node:24-alpine AS build
# Auvyra needs at least 2 GB of memory, 2 CPU cores and a 20 GB disk. A smaller server runs out of
# memory partway through this build, so it's turned away first, with a message saying why. The same
# check runs each time the container starts, so a ready-made image is held to it too.
COPY scripts/check-requirements.sh /tmp/check-requirements.sh
RUN sh /tmp/check-requirements.sh
WORKDIR /repo
RUN corepack enable
COPY . .
# Only the station and what it uses.
RUN pnpm install --frozen-lockfile --filter "@auvyra/web..."
ARG NEXT_PUBLIC_AUVYRA_URL=""
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_AUVYRA_URL=$NEXT_PUBLIC_AUVYRA_URL
RUN pnpm --filter @auvyra/web build

FROM node:24-alpine AS runtime
WORKDIR /app
# FFmpeg lets the station's Discord bot play the stream in voice channels.
RUN apk add --no-cache ffmpeg
# "::" listens on IPv6 and IPv4, so a health check that asks for localhost (which can mean ::1) gets an answer.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME="::"
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
ENV UPLOADS_DIR=/data/uploads
# The updater container shares two folders with this one. A new volume copies its folder, owner and all:
# the inbox is this app's to write, and the outbox is the updater's, which this app only reads.
RUN mkdir -p /data/uploads /updates/inbox /updates/outbox && chown -R node:node /data /updates/inbox
COPY --chown=node:node scripts/check-requirements.sh ./check-requirements.sh
# The patch notes the dashboard shows under What's New.
COPY --chown=node:node CHANGELOG.md ./CHANGELOG.md
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["sh", "-c", "sh check-requirements.sh && exec node apps/web/server.js"]
