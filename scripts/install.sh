#!/bin/sh
# Installs Auvyra on a Linux server with one command:
#
#   curl -fsSL https://auvyra.org/install.sh | sudo sh
#
# It checks the server is big enough, installs Docker and Compose v2 if they're missing, gets Auvyra,
# makes its secrets, and starts it. Give it a domain and it sets up HTTPS too. Options go after `-s --`:
#
#   curl -fsSL https://auvyra.org/install.sh | sudo sh -s -- --domain radio.example.com --database postgresql
#
#   --domain <name>      Serve Auvyra at https://<name>, with a certificate from Let's Encrypt.
#                        The domain must already point at this server, with ports 80 and 443 open.
#   --database <engine>  mongodb (the default), postgresql, mysql, mariadb or sqlite.
#   --dir <folder>       Where to put Auvyra. The default is /opt/auvyra.
#   --yes                Don't ask anything: install Docker if it's missing, and use the defaults.
#
# Without --yes, it asks before installing Docker, and asks for anything not given (when it can).
set -eu

REPO_URL="${AUVYRA_REPO_URL:-https://github.com/SkyBlox-Systems/Auvyra.git}"
DIR=/opt/auvyra
DATABASE=""
DOMAIN=""
YES=0
ASKED_DOMAIN=0

say() { printf '%s\n' "$*"; }
step() { printf '\n==> %s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) [ $# -ge 2 ] || stop "--domain needs a domain, such as radio.example.com."; DOMAIN=$2; ASKED_DOMAIN=1; shift 2 ;;
    --database) [ $# -ge 2 ] || stop "--database needs an engine."; DATABASE=$2; shift 2 ;;
    --dir) [ $# -ge 2 ] || stop "--dir needs a folder."; DIR=$2; shift 2 ;;
    --yes|-y) YES=1; shift ;;
    -h|--help)
      cat <<'HELP'
Installs Auvyra on this server: curl -fsSL https://auvyra.org/install.sh | sudo sh -s -- [options]
  --domain <name>      Serve Auvyra at https://<name>, with a certificate from Let's Encrypt
  --database <engine>  mongodb (the default), postgresql, mysql, mariadb or sqlite
  --dir <folder>       Where to put Auvyra (default /opt/auvyra)
  --yes                Don't ask anything, and use the defaults
HELP
      exit 0 ;;
    *) stop "I don't know the option $1. Run it with --help to see the options." ;;
  esac
done

# Questions are read from the terminal, because the script itself arrives on standard input.
can_ask() { [ "$YES" = 0 ] && [ -r /dev/tty ] && [ -w /dev/tty ] && ( : < /dev/tty ) 2>/dev/null; }
ask() { # question, default -> answer
  if can_ask; then
    printf '%s ' "$1" > /dev/tty
    read -r answer < /dev/tty || answer=""
    [ -n "$answer" ] && { printf '%s' "$answer"; return; }
  fi
  printf '%s' "$2"
}

say "Auvyra installer"

# ---- The server ---------------------------------------------------------------------------------------
[ "$(uname -s)" = Linux ] || stop "This installer is for Linux servers. On Windows or macOS, follow https://docs.auvyra.org/installation/docker"
[ "$(id -u)" = 0 ] || stop "Run it as root, with sudo: curl -fsSL https://auvyra.org/install.sh | sudo sh"
case "$(uname -m)" in
  x86_64|amd64|aarch64|arm64) ;;
  *) stop "Auvyra runs on 64-bit x86 or Arm servers. This one is $(uname -m)." ;;
esac

# Auvyra's minimum, the same as scripts/check-requirements.sh, checked before anything is installed.
step "Checking this server"
memory_kb=$(awk '/^MemTotal:/ { print $2 }' /proc/meminfo 2>/dev/null || echo "")
cpus=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo "")
disk_kb=$(df -Pk / 2>/dev/null | awk 'NR == 2 { print $(NF - 4) }' || echo "")
known() { case "$1" in ''|*[!0-9]*) return 1 ;; esac; }
gb() { awk -v kb="$1" 'BEGIN { printf "%.1f", kb / 1048576 }'; }
short=""
! known "$memory_kb" || [ "$memory_kb" -ge 1887437 ] || short="$short
  - Memory: this server has $(gb "$memory_kb") GB. Auvyra needs at least 2 GB."
! known "$cpus" || [ "$cpus" -ge 2 ] || short="$short
  - CPU cores: this server has $cpus. Auvyra needs at least 2."
! known "$disk_kb" || [ "$disk_kb" -ge 18874368 ] || short="$short
  - Disk: this server's disk is $(gb "$disk_kb") GB. Auvyra needs at least 20 GB."
if [ -n "$short" ]; then
  printf '\nThis server is too small to run Auvyra.%s\n\nMove to a bigger server, or resize this one, and run the installer again.\nNothing has been installed. See https://docs.auvyra.org/getting-started/requirements\n' "$short" >&2
  exit 1
fi
say "It meets Auvyra's minimum of 2 GB of memory, 2 CPU cores and a 20 GB disk."

# ---- What to install ----------------------------------------------------------------------------------
if [ -e "$DIR/.env" ]; then
  stop "Auvyra is already installed in $DIR. To update it, use Updates in the dashboard. To install a second copy, choose another folder with --dir."
fi
[ -n "$DATABASE" ] || DATABASE=$(ask "Which database? mongodb, postgresql, mysql, mariadb or sqlite [mongodb]:" mongodb)
case "$DATABASE" in
  mongodb|mongo) DATABASE=mongodb; COMPOSE=docker-compose.yml ;;
  postgresql|postgres) DATABASE=postgresql; COMPOSE=docker-compose.postgres.yml ;;
  mysql) COMPOSE=docker-compose.mysql.yml ;;
  mariadb) COMPOSE=docker-compose.mariadb.yml ;;
  sqlite) COMPOSE=docker-compose.sqlite.yml ;;
  *) stop "$DATABASE isn't a database Auvyra knows. Use mongodb, postgresql, mysql, mariadb or sqlite." ;;
esac
if [ "$ASKED_DOMAIN" = 0 ]; then
  DOMAIN=$(ask "The domain for your station, for HTTPS, such as radio.example.com (leave empty to skip):" "")
fi
DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed 's#^https\{0,1\}://##; s#/.*$##')
if [ -n "$DOMAIN" ]; then
  printf '%s' "$DOMAIN" | grep -Eq '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' || stop "$DOMAIN doesn't look like a domain. Give one like radio.example.com."
fi

# ---- Docker and Compose v2 ----------------------------------------------------------------------------
step "Checking Docker"
if ! command -v docker >/dev/null 2>&1; then
  answer=y
  [ "$YES" = 1 ] || answer=$(ask "Docker isn't installed. Install it now, from get.docker.com? [Y/n]" y)
  case "$answer" in [Nn]*) stop "Auvyra needs Docker. Install it, then run this again." ;; esac
  command -v curl >/dev/null 2>&1 || stop "curl is needed to install Docker."
  curl -fsSL https://get.docker.com | sh
fi
if ! docker compose version >/dev/null 2>&1; then
  say "Docker is here, but Compose v2 isn't. Adding it."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq
    apt-get install -y -qq docker-compose-v2 >/dev/null 2>&1 || apt-get install -y -qq docker-compose-plugin >/dev/null 2>&1 || true
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q docker-compose-plugin >/dev/null 2>&1 || true
  fi
  docker compose version >/dev/null 2>&1 || stop "Compose v2 couldn't be added. Install it (see https://docs.docker.com/compose/install/linux/), then run this again."
fi
docker info >/dev/null 2>&1 || { systemctl start docker 2>/dev/null || true; docker info >/dev/null 2>&1 || stop "Docker is installed but not running. Start it with: systemctl start docker"; }
say "$(docker --version), $(docker compose version | head -n 1)"

# ---- Auvyra -------------------------------------------------------------------------------------------
step "Getting Auvyra"
if ! command -v git >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then apt-get update -qq && apt-get install -y -qq git >/dev/null
  elif command -v dnf >/dev/null 2>&1; then dnf install -y -q git >/dev/null
  fi
  command -v git >/dev/null 2>&1 || stop "git is needed. Install it, then run this again."
fi
if [ -d "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  stop "$DIR already has files in it. Empty it, or choose another folder with --dir."
fi
mkdir -p "$DIR"
git clone -q "$REPO_URL" "$DIR"
cd "$DIR"
say "Auvyra $(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' apps/web/package.json | head -n 1) in $DIR."

# ---- Settings and secrets -----------------------------------------------------------------------------
step "Making your secrets"
secret() { od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'; }
set_value() { # name, value: replaces the line in .env, or adds it
  if grep -q "^$1=" .env; then
    sed "s#^$1=.*#$1=$2#" .env > .env.new && mv .env.new .env
  else
    printf '%s=%s\n' "$1" "$2" >> .env
  fi
}
umask 077
cp .env.example .env
set_value ENCRYPTION_KEY "$(secret 32)"
SETUP_TOKEN=$(secret 24)
set_value SETUP_TOKEN "$SETUP_TOKEN"
for name in MONGO_ROOT_PASSWORD POSTGRES_PASSWORD MYSQL_PASSWORD MYSQL_ROOT_PASSWORD MARIADB_PASSWORD MARIADB_ROOT_PASSWORD; do
  set_value "$name" "$(secret 24)"
done
if [ -n "$DOMAIN" ]; then
  set_value COMPOSE_FILE "$COMPOSE:docker-compose.https.yml"
  set_value AUVYRA_DOMAIN "$DOMAIN"
  set_value APP_URL "https://$DOMAIN"
  set_value TRUST_PROXY true
  # Only Caddy talks to Auvyra directly, so it isn't left open on plain http.
  set_value AUVYRA_PORT 127.0.0.1:3000
  ADDRESS="https://$DOMAIN"
else
  set_value COMPOSE_FILE "$COMPOSE"
  HOST=$(hostname -I 2>/dev/null | awk '{ print $1 }')
  ADDRESS="http://${HOST:-localhost}:3000"
  set_value APP_URL "$ADDRESS"
fi
say "Saved to $DIR/.env, readable only by root."

# ---- Start --------------------------------------------------------------------------------------------
step "Starting Auvyra"
say "It downloads Auvyra and its database first. That usually takes a minute or two."
docker compose up -d
healthy=0
i=0
while [ $i -lt 60 ]; do
  state=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(docker compose ps -q web | head -n 1)" 2>/dev/null || echo "")
  [ "$state" = healthy ] && { healthy=1; break; }
  sleep 5
  i=$((i + 1))
done
if [ "$healthy" != 1 ]; then
  printf '\nAuvyra was installed in %s, but hasn'"'"'t said it'"'"'s ready yet. See what it says with:\n  cd %s && docker compose logs web\n' "$DIR" "$DIR" >&2
  exit 1
fi

printf '\nAuvyra is running.\n\n  Open:         %s/setup\n  Setup token:  %s\n\n' "$ADDRESS" "$SETUP_TOKEN"
if [ -n "$DOMAIN" ]; then
  say "The certificate for $DOMAIN is fetched the first time someone visits. If the page doesn't open,"
  say "check $DOMAIN points at this server and ports 80 and 443 are open: cd $DIR && docker compose logs caddy"
else
  say "Port 3000 must be open in this server's firewall. To add HTTPS later, see https://docs.auvyra.org/installation/https"
fi
say "Your settings and secrets are in $DIR/.env. Keep a copy somewhere safe."
