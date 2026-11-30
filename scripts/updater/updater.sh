#!/bin/sh
# The Auvyra updater: one pass. The updater container runs this every 30 seconds, from a fresh copy,
# so an update can replace this file safely.
#
# It writes a heartbeat to /updates/status, and when the station has left a request in
# /updates/request, it installs that update: a release (CHANNEL=releases), or the newest commit on
# main (CHANNEL=main), whichever the station follows. Either way it:
#   1. checks the zip against the SHA-256 that auvyra.org publishes for the current release,
#      so it only ever installs a genuine release, whatever the station asks for
#   2. builds the new image while the old version keeps running
#   3. backs up the database into /updates/backups (the last five are kept)
#   4. replaces the code, restarts the web container, and waits for it to report healthy
#   5. if it doesn't, puts the old image and code back
#
# The station's web container never gets access to Docker. Only this container does, and it only
# reads the request and the zip that the station writes.

set -u
UPDATES=/updates
REPO=/repo
UPDATES_URL="${AUVYRA_UPDATES_URL:-https://auvyra.org/api/updates}"
COMPOSE_FILE_NAME="${AUVYRA_COMPOSE_FILE:-docker-compose.yml}"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# Status is a few KEY=value lines. Values are kept on one line and short.
STATE=""; STEP=""; VERSION=""; FROM=""; MESSAGE=""; FINISHED_AT=""; INSTALLED_COMMIT=""; GIT_HEAD=""
if [ -f "$UPDATES/status" ]; then
  while IFS='=' read -r key value; do
    case "$key" in
      STATE) STATE=$value ;; STEP) STEP=$value ;; VERSION) VERSION=$value ;; FROM) FROM=$value ;;
      MESSAGE) MESSAGE=$value ;; FINISHED_AT) FINISHED_AT=$value ;; INSTALLED_COMMIT) INSTALLED_COMMIT=$value ;;
      GIT_HEAD) GIT_HEAD=$value ;;
    esac
  done < "$UPDATES/status"
fi
[ -n "$STATE" ] || STATE=idle

# Which commit the code came from, so a station following main knows when it's up to date. Learnt
# from each update, or from the .git folder of an install made with git clone: at first, and again
# whenever that folder moves to another commit, which means someone updated by hand with git pull.
# (An update from the dashboard replaces the files but leaves .git alone, so .git only counts when
# it has changed since the last look.)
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
  {
    echo "STATE=$(clean "$STATE")"
    echo "STEP=$(clean "$STEP")"
    echo "VERSION=$(clean "$VERSION")"
    echo "FROM=$(clean "$FROM")"
    echo "MESSAGE=$(clean "$MESSAGE")"
    echo "FINISHED_AT=$(clean "$FINISHED_AT")"
    echo "INSTALLED_COMMIT=$(clean "$INSTALLED_COMMIT")"
    echo "GIT_HEAD=$(clean "$GIT_HEAD")"
    echo "HEARTBEAT=$(now)"
  } > "$UPDATES/status.part" && chmod 644 "$UPDATES/status.part" && mv -f "$UPDATES/status.part" "$UPDATES/status"
}

LOG="$UPDATES/update.log"
log() { echo "$(now) $*" >> "$LOG"; }
step() { STEP=$1; log "$1"; write_status; }

finish() { # state, message
  STATE=$1; MESSAGE=$2; STEP=""; FINISHED_AT=$(now)
  log "$2"
  write_status
  chmod 644 "$LOG" 2>/dev/null
  rm -rf "$UPDATES/work" "$UPDATES/incoming"
}

# A request left after a crash mid-update is not picked up twice.
if [ "$STATE" = "working" ] && [ ! -f "$UPDATES/request" ]; then
  STATE=failed; MESSAGE="The updater stopped partway through an update. Check the site, and the log below."; FINISHED_AT=$(now)
fi

write_status
[ -f "$UPDATES/request" ] || exit 0

# ---- Read the request strictly. The station writes it, so nothing in it is ever run. ---------------
field() { sed -n "s/^$1=//p" "$UPDATES/request" | head -n 1 | tr -d '\r'; }
CHANNEL=$(field CHANNEL); WANT_VERSION=$(field VERSION); COMMIT=$(field COMMIT); FILE=$(field FILE); WANT_SHA=$(field SHA256)
[ -n "$CHANNEL" ] || CHANNEL=releases
# What the update is called: its version, or the commit's short hash.
if [ "$CHANNEL" = main ]; then WANT=$(printf '%s' "$COMMIT" | cut -c1-7); else WANT=$WANT_VERSION; fi
mv -f "$UPDATES/request" "$UPDATES/request.taken"

: > "$LOG"
VERSION=$WANT; FROM=""; STATE=working; MESSAGE=""; FINISHED_AT=""
step "Starting the update to $WANT"

if { [ "$CHANNEL" != main ] && [ "$CHANNEL" != releases ]; } \
  || { [ "$CHANNEL" = releases ] && ! printf '%s' "$WANT_VERSION" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; } \
  || { [ "$CHANNEL" = main ] && ! printf '%s' "$COMMIT" | grep -Eq '^[0-9a-f]{40}$'; } \
  || [ "$FILE" != "incoming/auvyra-$WANT.zip" ] \
  || ! printf '%s' "$WANT_SHA" | grep -Eq '^[0-9a-f]{64}$'; then
  finish failed "The update request wasn't in the right shape, so nothing was changed."
  exit 0
fi
ZIP="$UPDATES/$FILE"
[ -f "$ZIP" ] || { finish failed "The downloaded update is missing, so nothing was changed."; exit 0; }

# ---- 1. Only a genuine release ----------------------------------------------------------------------
step "Checking the download against auvyra.org"
HAVE_SHA=$(sha256sum "$ZIP" | cut -d' ' -f1)
if [ "$CHANNEL" = main ]; then PUBLISHED=$(wget -q -T 30 -O - "$UPDATES_URL?channel=main" 2>/dev/null); else PUBLISHED=$(wget -q -T 30 -O - "$UPDATES_URL" 2>/dev/null); fi
PUBLISHED_SHA=$(printf '%s' "$PUBLISHED" | sed -n 's/.*"sha256":"\([0-9a-f]\{64\}\)".*/\1/p')
PUBLISHED_VERSION=$(printf '%s' "$PUBLISHED" | sed -n 's/.*"version":"\([0-9.]*\)".*/\1/p')
PUBLISHED_COMMIT=$(printf '%s' "$PUBLISHED" | sed -n 's/.*"commit":"\([0-9a-f]\{40\}\)".*/\1/p')
if [ -z "$PUBLISHED_SHA" ]; then
  finish failed "Couldn't ask auvyra.org what's current, so nothing was changed. It will be tried again."
  exit 0
fi
same_update=no
if [ "$CHANNEL" = main ] && [ "$PUBLISHED_COMMIT" = "$COMMIT" ]; then same_update=yes; fi
if [ "$CHANNEL" = releases ] && [ "$PUBLISHED_VERSION" = "$WANT_VERSION" ]; then same_update=yes; fi
if [ "$same_update" != yes ] || [ "$HAVE_SHA" != "$PUBLISHED_SHA" ] || [ "$HAVE_SHA" != "$WANT_SHA" ]; then
  finish failed "The download doesn't match the release auvyra.org publishes, so it wasn't installed."
  exit 0
fi

# ---- Unpack, and check it is Auvyra at the version asked for ------------------------------------------
step "Unpacking"
rm -rf "$UPDATES/work" && mkdir -p "$UPDATES/work/new"
if ! unzip -q "$ZIP" -d "$UPDATES/work/new"; then finish failed "The download couldn't be unpacked, so nothing was changed."; exit 0; fi
# GitHub puts everything in one folder named after the commit.
SRC=$(find "$UPDATES/work/new" -mindepth 1 -maxdepth 1 -type d | head -n 1)
if [ -z "$SRC" ] || [ ! -f "$SRC/$COMPOSE_FILE_NAME" ] || [ ! -f "$SRC/apps/web/package.json" ]; then
  finish failed "The download isn't an Auvyra release, so nothing was changed."
  exit 0
fi
NEW_VERSION=$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$SRC/apps/web/package.json" | head -n 1)
FROM=$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$REPO/apps/web/package.json" | head -n 1)
if [ "$CHANNEL" = releases ] && [ "$NEW_VERSION" != "$WANT_VERSION" ]; then
  finish failed "The release says it's version $NEW_VERSION, not $WANT_VERSION, so it wasn't installed."
  exit 0
fi
# The commit it came from: given for main, and the end of GitHub's folder name for a release.
if [ "$CHANNEL" = main ]; then NEW_COMMIT=$COMMIT; else NEW_COMMIT=$(basename "$SRC" | sed -n 's/.*-\([0-9a-f]\{7,40\}\)$/\1/p'); fi

# ---- Which Compose project this is --------------------------------------------------------------------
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
docker tag "$OLD_IMAGE_ID" "$IMAGE_NAME-rollback" >> "$LOG" 2>&1 || docker tag "$OLD_IMAGE_ID" "${IMAGE_NAME%%:*}:rollback" >> "$LOG" 2>&1

# ---- Keep the current code, to put back if anything goes wrong ----------------------------------------
step "Saving the current version"
( cd "$REPO" && find . -type f ! -path './.git/*' ! -path '*/node_modules/*' ! -path './.next/*' ! -path '*/.next/*' | sort > "$UPDATES/work/old-files" )
tar -C "$REPO" -cf "$UPDATES/work/old-code.tar" -T "$UPDATES/work/old-files" 2>> "$LOG"
( cd "$SRC" && find . -type f | sort > "$UPDATES/work/new-files" )

restore_code() {
  # Files only the new version has go, then the old files come back.
  comm -13 "$UPDATES/work/old-files" "$UPDATES/work/new-files" | while IFS= read -r path; do rm -f "$REPO/$path"; done
  tar -C "$REPO" -xf "$UPDATES/work/old-code.tar" 2>> "$LOG"
}

# ---- Put the new code in place. Settings files (.env) are never touched. ------------------------------
step "Copying the new version"
if [ -f "$UPDATES/manifest" ]; then
  # Files the last release had and this one doesn't are removed, so nothing stale is built.
  comm -23 "$UPDATES/manifest" "$UPDATES/work/new-files" | while IFS= read -r path; do
    case "$path" in */.env | */.env.*) ;; *) rm -f "$REPO/$path" ;; esac
  done
fi
( cd "$SRC" && find . -type f ! -name '.env' ! -name '.env.*' -o -name '.env.example' ) | while IFS= read -r path; do
  mkdir -p "$REPO/$(dirname "$path")" && cp -f "$SRC/$path" "$REPO/$path"
done

# ---- 2. Get the new image while the old version keeps running -----------------------------------------
# A release's Compose file names its ready-made image, which is downloaded. Without one (a copy built
# from main), or if the download fails, it's built from the new code here instead.
got_image=0
if compose config 2>/dev/null | grep -q 'image: ghcr.io/skyblox-systems/auvyra:'; then
  step "Downloading $WANT. The site stays up while this runs."
  if compose pull web >> "$LOG" 2>&1; then got_image=1; else log "The ready-made image couldn't be downloaded, so it will be built here."; fi
fi
if [ "$got_image" != 1 ]; then
  step "Building $WANT. The site stays up while this runs."
  if ! compose build web >> "$LOG" 2>&1; then
    restore_code
    finish failed "Version $WANT didn't build, so the site was left on $FROM. The log below says why."
    exit 0
  fi
fi

# ---- 3. Back up the database ---------------------------------------------------------------------------
step "Backing up the database"
mkdir -p "$UPDATES/backups"
STAMP=$(date -u +%Y%m%d-%H%M%S)
SERVICES=$(compose config --services 2>/dev/null)
backup_ok=1
BACKUP=""
# Each dump goes to a file first and is only compressed if it worked, so a failed dump can't pass as a backup.
dump() { # service, name, command
  BACKUP="$STAMP-$FROM-$2.gz"
  compose exec -T "$1" sh -c "$3" > "$UPDATES/backups/$STAMP-$FROM-$2" 2>> "$LOG" && gzip "$UPDATES/backups/$STAMP-$FROM-$2" || backup_ok=0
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
  docker cp "$WEB_ID:/data/auvyra.sqlite" "$UPDATES/backups/$BACKUP" >> "$LOG" 2>&1 || backup_ok=0
  docker cp "$WEB_ID:/data/auvyra.sqlite-wal" "$UPDATES/backups/$STAMP-$FROM-auvyra.sqlite-wal" > /dev/null 2>&1 || true
fi
LATEST_BACKUP=$BACKUP
if [ "$backup_ok" != 1 ] || [ -z "$LATEST_BACKUP" ] || [ ! -s "$UPDATES/backups/$LATEST_BACKUP" ]; then
  rm -f "$UPDATES/backups/$STAMP-"*
  restore_code
  finish failed "The database couldn't be backed up, so the update wasn't installed. The site is still on $FROM."
  exit 0
fi
# The newest five backups are kept. A SQLite backup is two files, so files are grouped by their time.
ls "$UPDATES/backups" | cut -c1-15 | sort -ru | tail -n +6 | while IFS= read -r old; do rm -f "$UPDATES/backups/$old"-*; done
log "Backed up to backups/$LATEST_BACKUP"

# ---- 4. Restart on the new version, and wait for it to say it's healthy --------------------------------
step "Restarting on $WANT"
if compose up -d --no-deps --no-build --force-recreate web >> "$LOG" 2>&1; then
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
  cp -f "$UPDATES/work/new-files" "$UPDATES/manifest"
  INSTALLED_COMMIT=$NEW_COMMIT
  finish done "Updated to $WANT. The database backup from before is in the updates volume, backups/$LATEST_BACKUP."
  exit 0
fi

# ---- 5. It didn't start: the old version comes back ----------------------------------------------------
step "Version $WANT didn't start. Putting $FROM back."
docker tag "$OLD_IMAGE_ID" "$IMAGE_NAME" >> "$LOG" 2>&1
restore_code
compose up -d --no-deps --no-build --force-recreate web >> "$LOG" 2>&1
finish rolled-back "Version $WANT didn't start, so the station went back to $FROM. If $WANT changed the database, the backup from before is backups/$LATEST_BACKUP."
