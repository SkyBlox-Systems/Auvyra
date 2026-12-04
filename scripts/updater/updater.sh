#!/bin/sh
# The Auvyra updater: one pass. The updater container runs this every 30 seconds, from a fresh copy,
# so an update can replace this file safely.
#
# Three folders, each on its own volume, keep the station's web container from steering anything
# here:
#   /inbox    the station writes its request, the zip and the release's signed description here.
#             This container mounts it read-only, and copies what it needs out before using it.
#   /outbox   this container writes its status and log here. The station mounts it read-only.
#   /updates  this container's own work: the unpacked update, the copy of the code kept for a
#             rollback, the list of files installed, and database backups. The station never
#             mounts it.
#
# An update is installed only when its description is signed with Auvyra's release key, whose public
# half is below. The signature covers the version, the commit, the zip's SHA-256 and the image's
# digest, so neither auvyra.org nor the station can hand over anything else, or an older version.
# Then it:
#   1. downloads the signed image by its digest (or builds one, for an unsigned copy of main)
#   2. backs up the database into /updates/backups (the last five are kept)
#   3. replaces the code, restarts the web container, and waits for it to report healthy
#   4. if it doesn't, puts the old image and code back
#
# The station's web container never gets access to Docker. Only this container does.

set -u
umask 077
INBOX=/inbox
OUTBOX=/outbox
PRIVATE=/updates
REPO=/repo
COMPOSE_FILE_NAME="${AUVYRA_COMPOSE_FILE:-docker-compose.yml}"
# Which updates this server takes. Set on this container, never read from the station's request.
CHANNEL_PINNED="${AUVYRA_UPDATE_CHANNEL:-releases}"
UPDATES_URL="${AUVYRA_UPDATES_URL:-https://auvyra.org/api/updates}"

# Auvyra's release key (Ed25519, the public half, as base64 SPKI). The private half is kept offline,
# and scripts/sign-release.mjs signs each release with it.
RELEASE_PUBLIC_KEY="MCowBQYDK2VwAyEAoESx49o5lzcwhzzr2pnF2PcXe8tXb4BO8cFBTj3pHv4="

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# ---- An updater container from before the folders were split recreates itself, then stops. --------
# An update replaces this file but not the container running it, so the first pass after updating
# from an older Auvyra runs here without /inbox and /outbox. Compose is asked, from a short-lived
# container of its own, to recreate this one from the new Compose file.
recreate_self() {
  me=$(hostname)
  project=$(docker inspect "$me" --format '{{index .Config.Labels "com.docker.compose.project"}}' 2>/dev/null)
  dir=$(docker inspect "$me" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' 2>/dev/null)
  files=$(docker inspect "$me" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' 2>/dev/null)
  image=$(docker inspect "$me" --format '{{.Config.Image}}' 2>/dev/null)
  case "$dir" in /*) ;; *) echo "$(now) Can't recreate the updater from here. Run: docker compose up -d updater" >&2; return 1 ;; esac
  [ -n "$project" ] && [ -n "$files" ] && [ -n "$image" ] || return 1
  args=""
  old_ifs=$IFS; IFS=,
  for file in $files; do args="$args -f $file"; done
  IFS=$old_ifs
  # shellcheck disable=SC2086
  docker run -d --rm -v /var/run/docker.sock:/var/run/docker.sock -v "$dir:$dir:ro" -w "$dir" "$image" \
    sh -c "sleep 3; docker compose -p '$project'$args up -d --no-deps --force-recreate updater" > /dev/null 2>&1
}
if [ ! -d "$INBOX" ] || [ ! -d "$OUTBOX" ]; then
  # Tried at most every ten minutes, in case Compose can't do it from here.
  if [ -z "$(find "$PRIVATE/recreating" -mmin -10 2>/dev/null)" ]; then
    : > "$PRIVATE/recreating"
    recreate_self
  fi
  exit 0
fi
rm -f "$PRIVATE/recreating"

# ---- This container's own folder. Anything an older version let the station leave here goes. ------
mkdir -p "$PRIVATE/backups"
chmod 700 "$PRIVATE"
find "$PRIVATE" -type l -exec rm -f {} + 2>/dev/null
for leftover in request request.taken request.part status status.part update.log incoming; do rm -rf "${PRIVATE:?}/$leftover"; done

# Status is a few KEY=value lines, written only here, in /outbox, which the station can't write to.
STATE=""; STEP=""; VERSION=""; FROM=""; MESSAGE=""; FINISHED_AT=""; INSTALLED_COMMIT=""; GIT_HEAD=""; LAST_REQUEST=""
if [ -f "$PRIVATE/state" ]; then
  while IFS='=' read -r key value; do
    case "$key" in
      STATE) STATE=$value ;; STEP) STEP=$value ;; VERSION) VERSION=$value ;; FROM) FROM=$value ;;
      MESSAGE) MESSAGE=$value ;; FINISHED_AT) FINISHED_AT=$value ;; INSTALLED_COMMIT) INSTALLED_COMMIT=$value ;;
      GIT_HEAD) GIT_HEAD=$value ;; LAST_REQUEST) LAST_REQUEST=$value ;;
    esac
  done < "$PRIVATE/state"
fi
[ -n "$STATE" ] || STATE=idle

# Which commit the code came from, so a station following main knows when it's up to date. Learnt
# from each update, or from the .git folder of an install made with git clone: at first, and again
# whenever that folder moves to another commit, which means someone updated by hand with git pull.
GIT_NOW=""
if [ -f "$REPO/.git/HEAD" ]; then
  head=$(head -n 1 "$REPO/.git/HEAD")
  case "$head" in
    "ref: "*)
      ref=${head#ref: }
      if [ -f "$REPO/.git/$ref" ]; then GIT_NOW=$(head -n 1 "$REPO/.git/$ref")
      elif [ -f "$REPO/.git/packed-refs" ]; then GIT_NOW=$(grep " $ref\$" "$REPO/.git/packed-refs" | cut -d' ' -f1 | head -n 1)
      fi ;;
    *) GIT_NOW=$head ;;
  esac
  printf '%s' "$GIT_NOW" | grep -Eq '^[0-9a-f]{40}$' || GIT_NOW=""
fi
if [ -n "$GIT_NOW" ]; then
  if [ -z "$INSTALLED_COMMIT" ] || { [ -n "$GIT_HEAD" ] && [ "$GIT_NOW" != "$GIT_HEAD" ]; }; then INSTALLED_COMMIT=$GIT_NOW; fi
  GIT_HEAD=$GIT_NOW
fi

write_status() {
  clean() { printf '%s' "$1" | tr -d '\r\n' | cut -c1-400; }
  lines=$(
    echo "STATE=$(clean "$STATE")"
    echo "STEP=$(clean "$STEP")"
    echo "VERSION=$(clean "$VERSION")"
    echo "FROM=$(clean "$FROM")"
    echo "MESSAGE=$(clean "$MESSAGE")"
    echo "FINISHED_AT=$(clean "$FINISHED_AT")"
    echo "INSTALLED_COMMIT=$(clean "$INSTALLED_COMMIT")"
    echo "GIT_HEAD=$(clean "$GIT_HEAD")"
  )
  # Kept here, to read back next time, with the last request handled; shown to the station in /outbox.
  { echo "$lines"; echo "LAST_REQUEST=$(clean "$LAST_REQUEST")"; } > "$PRIVATE/state.part" && mv -f "$PRIVATE/state.part" "$PRIVATE/state"
  { echo "$lines"; echo "HEARTBEAT=$(now)"; } > "$OUTBOX/status.part" && chmod 644 "$OUTBOX/status.part" && mv -f "$OUTBOX/status.part" "$OUTBOX/status"
}

LOG="$OUTBOX/update.log"
log() { echo "$(now) $*" >> "$LOG"; chmod 644 "$LOG" 2>/dev/null; }
step() { STEP=$1; log "$1"; write_status; }

finish() { # state, message
  STATE=$1; MESSAGE=$2; STEP=""; FINISHED_AT=$(now)
  log "$2"
  write_status
  rm -rf "$PRIVATE/work"
}

# A request left after a crash mid-update is not picked up twice.
if [ "$STATE" = "working" ]; then
  STATE=failed; MESSAGE="The updater stopped partway through an update. Check the site, and the log below."; FINISHED_AT=$(now)
fi

write_status
[ -f "$INBOX/request" ] && [ ! -L "$INBOX/request" ] || exit 0

# ---- Take a copy of the request, then read it strictly. Nothing in it is ever run. ---------------------
rm -rf "$PRIVATE/work" && mkdir -p "$PRIVATE/work"
head -c 4096 "$INBOX/request" > "$PRIVATE/work/request" 2>/dev/null
field() { sed -n "s/^$1=//p" "$PRIVATE/work/request" | head -n 1 | tr -d '\r'; }
REQUEST_ID=$(field ID); CHANNEL=$(field CHANNEL); WANT_VERSION=$(field VERSION); COMMIT=$(field COMMIT); WANT_SHA=$(field SHA256)
printf '%s' "$REQUEST_ID" | grep -Eq '^[0-9a-f-]{36}$' || { rm -rf "$PRIVATE/work"; exit 0; }
# The station's request stays in its folder, which this container can't change, so one already handled is skipped.
[ "$REQUEST_ID" = "$LAST_REQUEST" ] && { rm -rf "$PRIVATE/work"; exit 0; }
LAST_REQUEST=$REQUEST_ID

# Nothing from the request is shown, or written anywhere, until it has passed these checks.
if [ "$CHANNEL" != "$CHANNEL_PINNED" ] \
  || { [ "$CHANNEL" != main ] && [ "$CHANNEL" != releases ]; } \
  || { [ "$CHANNEL" = releases ] && ! printf '%s' "$WANT_VERSION" | grep -Eq '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'; } \
  || { [ "$CHANNEL" = main ] && ! printf '%s' "$COMMIT" | grep -Eq '^[0-9a-f]{40}$'; } \
  || ! printf '%s' "$WANT_SHA" | grep -Eq '^[0-9a-f]{64}$'; then
  : > "$LOG"
  VERSION=""; FROM=""
  if [ "$CHANNEL" != "$CHANNEL_PINNED" ]; then
    finish failed "This server takes updates from $CHANNEL_PINNED only (AUVYRA_UPDATE_CHANNEL), so nothing was changed."
  else
    finish failed "The update request wasn't in the right shape, so nothing was changed."
  fi
  exit 0
fi
if [ "$CHANNEL" = main ]; then WANT=$(printf '%s' "$COMMIT" | cut -c1-7); else WANT=$WANT_VERSION; fi

: > "$LOG"
VERSION=$WANT; FROM=""; STATE=working; MESSAGE=""; FINISHED_AT=""
step "Starting the update to $WANT"

# ---- Copy the zip out of the station's folder, refusing anything that isn't a plain file -----------------
ZIP_IN="$INBOX/incoming/auvyra-$WANT.zip"
ZIP="$PRIVATE/work/update.zip"
if [ -L "$INBOX/incoming" ] || [ -L "$ZIP_IN" ] || [ ! -f "$ZIP_IN" ]; then
  finish failed "The downloaded update is missing, so nothing was changed."
  exit 0
fi
cp "$ZIP_IN" "$ZIP" 2>/dev/null
if [ -L "$ZIP" ] || [ ! -f "$ZIP" ]; then finish failed "The downloaded update couldn't be read, so nothing was changed."; exit 0; fi
for part in release.json release.json.sig; do
  if [ -f "$INBOX/incoming/$part" ] && [ ! -L "$INBOX/incoming/$part" ]; then head -c 8192 "$INBOX/incoming/$part" > "$PRIVATE/work/$part"; fi
done
HAVE_SHA=$(sha256sum "$ZIP" | cut -d' ' -f1)

# ---- Which Compose project this is, and the image running now ------------------------------------------
PROJECT=$(docker inspect "$(hostname)" --format '{{index .Config.Labels "com.docker.compose.project"}}' 2>/dev/null)
[ -n "$PROJECT" ] || { finish failed "The updater couldn't tell which Docker Compose project it belongs to."; exit 0; }
compose() {
  if [ -f "$REPO/docker-compose.override.yml" ] && [ "$COMPOSE_FILE_NAME" = "docker-compose.yml" ]; then
    docker compose -p "$PROJECT" --project-directory "$REPO" -f "$REPO/$COMPOSE_FILE_NAME" -f "$REPO/docker-compose.override.yml" "$@"
  else
    docker compose -p "$PROJECT" --project-directory "$REPO" -f "$REPO/$COMPOSE_FILE_NAME" "$@"
  fi
}
WEB_ID=$(compose ps -q web 2>/dev/null | head -n 1)
OLD_IMAGE_ID=$(docker inspect --format '{{.Image}}' "$WEB_ID" 2>/dev/null)
IMAGE_NAME=$(docker inspect --format '{{.Config.Image}}' "$WEB_ID" 2>/dev/null)
if [ -z "$WEB_ID" ] || [ -z "$OLD_IMAGE_ID" ] || [ -z "$IMAGE_NAME" ]; then
  finish failed "The station's web container isn't running, so the update wasn't started."
  exit 0
fi
FROM=$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$REPO/apps/web/package.json" | head -n 1)

# ---- 1. Only a genuine release ----------------------------------------------------------------------------
NEW_IMAGE=""
NEW_COMMIT=""
if [ "$CHANNEL" = releases ]; then
  step "Checking the release's signature"
  if [ ! -s "$PRIVATE/work/release.json" ] || [ ! -s "$PRIVATE/work/release.json.sig" ]; then
    finish failed "This release isn't signed, so it wasn't installed."
    exit 0
  fi
  # Checked with Node, from the image running now: code this server already trusts. It runs with no
  # network, read-only, and only reads what it's given.
  VERIFIED=$(
    { tr -d '\r\n' < "$PRIVATE/work/release.json"; echo; tr -d '\r\n' < "$PRIVATE/work/release.json.sig"; echo; } |
      docker run --rm -i --network none --read-only --cap-drop ALL --security-opt no-new-privileges:true \
        --user node --entrypoint node -e "KEY=$RELEASE_PUBLIC_KEY" -e "FROM=$FROM" "$OLD_IMAGE_ID" -e '
const crypto = require("node:crypto");
let input = "";
process.stdin.on("data", (chunk) => { input += chunk; if (input.length > 20000) process.exit(2); });
process.stdin.on("end", () => {
  const [manifest = "", signature = ""] = input.split("\n");
  const key = crypto.createPublicKey({ key: Buffer.from(process.env.KEY, "base64"), format: "der", type: "spki" });
  if (!crypto.verify(null, Buffer.from(manifest), key, Buffer.from(signature, "base64"))) process.exit(3);
  const r = JSON.parse(manifest);
  const ok = r.name === "auvyra" && r.channel === "releases"
    && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(r.version) && /^[0-9a-f]{40}$/.test(r.commit) && /^[0-9a-f]{64}$/.test(r.sha256)
    && /^ghcr\.io\/skyblox-systems\/auvyra@sha256:[0-9a-f]{64}$/.test(r.image);
  if (!ok) process.exit(4);
  const parts = (v) => v.split(".").map(Number);
  const [a, b] = [parts(r.version), parts(process.env.FROM || "0.0.0")];
  const newer = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (!(newer > 0)) process.exit(5);
  console.log([r.version, r.commit, r.sha256, r.image].join(" "));
});' 2>/dev/null
  )
  code=$?
  if [ "$code" = 5 ]; then finish failed "Version $WANT isn't newer than $FROM, and the updater never goes back to an older version."; exit 0; fi
  set -- $VERIFIED
  if [ "$code" != 0 ] || [ $# -ne 4 ]; then finish failed "The release's signature doesn't check out, so it wasn't installed."; exit 0; fi
  SIGNED_VERSION=$1; NEW_COMMIT=$2; SIGNED_SHA=$3; NEW_IMAGE=$4
  if [ "$SIGNED_VERSION" != "$WANT_VERSION" ] || [ "$SIGNED_SHA" != "$HAVE_SHA" ] || [ "$HAVE_SHA" != "$WANT_SHA" ]; then
    finish failed "The download doesn't match the signed release, so it wasn't installed."
    exit 0
  fi
else
  # Every commit on main: for testers and development copies only, never a public install. It can't be
  # signed, so it's checked against what auvyra.org publishes, over https only.
  step "Checking the download against auvyra.org"
  case "$UPDATES_URL" in https://*) ;; *) finish failed "The update address must start with https://, so nothing was changed."; exit 0 ;; esac
  PUBLISHED=$(wget -q -T 30 -O - "$UPDATES_URL?channel=main" 2>/dev/null)
  PUBLISHED_SHA=$(printf '%s' "$PUBLISHED" | sed -n 's/.*"sha256":"\([0-9a-f]\{64\}\)".*/\1/p')
  PUBLISHED_COMMIT=$(printf '%s' "$PUBLISHED" | sed -n 's/.*"commit":"\([0-9a-f]\{40\}\)".*/\1/p')
  if [ -z "$PUBLISHED_SHA" ] || [ "$PUBLISHED_COMMIT" != "$COMMIT" ] || [ "$HAVE_SHA" != "$PUBLISHED_SHA" ] || [ "$HAVE_SHA" != "$WANT_SHA" ]; then
    finish failed "The download doesn't match what auvyra.org publishes, so it wasn't installed."
    exit 0
  fi
  NEW_COMMIT=$COMMIT
fi

# ---- Unpack, and check it is Auvyra at the version asked for ------------------------------------------
step "Unpacking"
mkdir -p "$PRIVATE/work/new"
if ! unzip -q "$ZIP" -d "$PRIVATE/work/new"; then finish failed "The download couldn't be unpacked, so nothing was changed."; exit 0; fi
# Links in a release could point anywhere once copied; a release never has any.
if [ -n "$(find "$PRIVATE/work/new" -type l | head -n 1)" ]; then finish failed "The download has links in it, which a release never does, so it wasn't installed."; exit 0; fi
# Everything is in one folder, named after the release or the commit.
SRC=$(find "$PRIVATE/work/new" -mindepth 1 -maxdepth 1 -type d | head -n 1)
if [ -z "$SRC" ] || [ ! -f "$SRC/$COMPOSE_FILE_NAME" ] || [ ! -f "$SRC/apps/web/package.json" ]; then
  finish failed "The download isn't an Auvyra release, so nothing was changed."
  exit 0
fi
NEW_VERSION=$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$SRC/apps/web/package.json" | head -n 1)
if [ "$CHANNEL" = releases ] && [ "$NEW_VERSION" != "$WANT_VERSION" ]; then
  finish failed "The release says it's version $NEW_VERSION, not $WANT_VERSION, so it wasn't installed."
  exit 0
fi
docker tag "$OLD_IMAGE_ID" "$IMAGE_NAME-rollback" >> "$LOG" 2>&1 || docker tag "$OLD_IMAGE_ID" "${IMAGE_NAME%%:*}:rollback" >> "$LOG" 2>&1

# A path from a file list is only used inside the repository.
inside() { case "$1" in ./*) case "$1" in */../* | */..) return 1 ;; esac; return 0 ;; *) return 1 ;; esac; }

# ---- Keep the current code, to put back if anything goes wrong ----------------------------------------
step "Saving the current version"
( cd "$REPO" && find . -type f ! -path './.git/*' ! -path '*/node_modules/*' ! -path './.next/*' ! -path '*/.next/*' | sort > "$PRIVATE/work/old-files" )
tar -C "$REPO" -cf "$PRIVATE/work/old-code.tar" -T "$PRIVATE/work/old-files" 2>> "$LOG"
( cd "$SRC" && find . -type f | sort > "$PRIVATE/work/new-files" )

restore_code() {
  # Files only the new version has go, then the old files come back.
  comm -13 "$PRIVATE/work/old-files" "$PRIVATE/work/new-files" | while IFS= read -r path; do inside "$path" && rm -f "$REPO/$path"; done
  tar -C "$REPO" -xf "$PRIVATE/work/old-code.tar" 2>> "$LOG"
}

# ---- Put the new code in place. Settings files (.env) are never touched. ------------------------------
step "Copying the new version"
if [ -f "$PRIVATE/manifest" ]; then
  # Files the last release had and this one doesn't are removed, so nothing stale is built.
  comm -23 "$PRIVATE/manifest" "$PRIVATE/work/new-files" | while IFS= read -r path; do
    inside "$path" || continue
    case "$path" in */.env | */.env.*) ;; *) rm -f "$REPO/$path" ;; esac
  done
fi
( cd "$SRC" && find . -type f ! -name '.env' ! -name '.env.*' -o -name '.env.example' ) | while IFS= read -r path; do
  inside "$path" || continue
  mkdir -p "$REPO/$(dirname "$path")" && cp -f "$SRC/$path" "$REPO/$path"
done

# ---- 2. Get the new image while the old version keeps running -----------------------------------------
# A signed release names its image by digest, so exactly the image that was signed is used. An
# unsigned copy of main is built from its code here instead.
if [ -n "$NEW_IMAGE" ]; then
  step "Downloading $WANT. The site stays up while this runs."
  if ! docker pull "$NEW_IMAGE" >> "$LOG" 2>&1 || ! docker tag "$NEW_IMAGE" "ghcr.io/skyblox-systems/auvyra:$WANT" >> "$LOG" 2>&1; then
    restore_code
    finish failed "The signed image for $WANT couldn't be downloaded, so the site was left on $FROM. The log below says why."
    exit 0
  fi
else
  step "Building $WANT. The site stays up while this runs."
  if ! compose build web >> "$LOG" 2>&1; then
    restore_code
    finish failed "Version $WANT didn't build, so the site was left on $FROM. The log below says why."
    exit 0
  fi
fi

# ---- 3. Back up the database ---------------------------------------------------------------------------
step "Backing up the database"
mkdir -p "$PRIVATE/backups"
STAMP=$(date -u +%Y%m%d-%H%M%S)
SERVICES=$(compose config --services 2>/dev/null)
backup_ok=1
BACKUP=""
# Each dump goes to a file first and is only compressed if it worked, so a failed dump can't pass as a backup.
dump() { # service, name, command
  BACKUP="$STAMP-$FROM-$2.gz"
  compose exec -T "$1" sh -c "$3" > "$PRIVATE/backups/$STAMP-$FROM-$2" 2>> "$LOG" && gzip "$PRIVATE/backups/$STAMP-$FROM-$2" || backup_ok=0
}
if echo "$SERVICES" | grep -qx mongo; then
  dump mongo mongodb.archive 'mongodump --quiet --archive -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin'
elif echo "$SERVICES" | grep -qx postgres; then
  dump postgres postgresql.sql 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"'
elif echo "$SERVICES" | grep -qx mysql; then
  dump mysql mysql.sql 'mysqldump --single-transaction -u root -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
elif echo "$SERVICES" | grep -qx mariadb; then
  dump mariadb mariadb.sql 'mariadb-dump --single-transaction -u root -p"$MARIADB_ROOT_PASSWORD" "$MARIADB_DATABASE"'
else
  # SQLite: copied out of the web container, with its journal if there is one.
  BACKUP="$STAMP-$FROM-auvyra.sqlite"
  docker cp "$WEB_ID:/data/auvyra.sqlite" "$PRIVATE/backups/$BACKUP" >> "$LOG" 2>&1 || backup_ok=0
  docker cp "$WEB_ID:/data/auvyra.sqlite-wal" "$PRIVATE/backups/$STAMP-$FROM-auvyra.sqlite-wal" > /dev/null 2>&1 || true
fi
LATEST_BACKUP=$BACKUP
if [ "$backup_ok" != 1 ] || [ -z "$LATEST_BACKUP" ] || [ ! -s "$PRIVATE/backups/$LATEST_BACKUP" ]; then
  rm -f "$PRIVATE/backups/$STAMP-"*
  restore_code
  finish failed "The database couldn't be backed up, so the update wasn't installed. The site is still on $FROM."
  exit 0
fi
# The newest five backups are kept. A SQLite backup is two files, so files are grouped by their time.
ls "$PRIVATE/backups" | cut -c1-15 | sort -ru | tail -n +6 | while IFS= read -r old; do rm -f "$PRIVATE/backups/$old"-*; done
log "Backed up to backups/$LATEST_BACKUP"

# ---- 4. Restart on the new version, and wait for it to say it's healthy --------------------------------
step "Restarting on $WANT"
if compose up -d --no-deps --no-build --pull never --force-recreate web >> "$LOG" 2>&1; then
  healthy=0
  i=0
  while [ $i -lt 60 ]; do
    sleep 5
    i=$((i + 1))
    NEW_ID=$(compose ps -q web 2>/dev/null | head -n 1)
    HEALTH=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$NEW_ID" 2>/dev/null)
    [ "$HEALTH" = "healthy" ] && { healthy=1; break; }
    [ "$HEALTH" = "unhealthy" ] && break
  done
else
  healthy=0
fi

if [ "$healthy" = 1 ]; then
  cp -f "$PRIVATE/work/new-files" "$PRIVATE/manifest"
  INSTALLED_COMMIT=$NEW_COMMIT
  finish done "Updated to $WANT. The database backup from before is kept by the updater, as backups/$LATEST_BACKUP."
  # The update may change how this container is set up, so it's recreated from the new Compose file.
  recreate_self
  exit 0
fi

# ---- 5. It didn't start: the old version comes back ----------------------------------------------------
step "Version $WANT didn't start. Putting $FROM back."
docker tag "$OLD_IMAGE_ID" "$IMAGE_NAME" >> "$LOG" 2>&1
restore_code
compose up -d --no-deps --no-build --pull never --force-recreate web >> "$LOG" 2>&1
finish rolled-back "Version $WANT didn't start, so the station went back to $FROM. If $WANT changed the database, the backup from before is backups/$LATEST_BACKUP, kept by the updater."
