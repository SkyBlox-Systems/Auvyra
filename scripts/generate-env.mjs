#!/usr/bin/env node
// Creates a .env with strong random secrets. An existing file keeps what it has
// and gains only the secrets it lacks, such as a password for a new database engine.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, statfsSync, writeFileSync, chmodSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";

// Auvyra's minimum for a Docker install, the same as scripts/check-requirements.sh, which the Docker
// build runs too. Checked here first, so nobody sets up a server that can't run it.
const GIB = 1024 ** 3;
const minimum = { memory: 1.8 * GIB, cpus: 2, disk: 18 * GIB };
const gb = (bytes) => (bytes / GIB).toFixed(1);
const too = [];
const memory = totalmem();
if (memory < minimum.memory) too.push(`Memory: this server has ${gb(memory)} GB. Auvyra needs at least 2 GB.`);
const cpus = availableParallelism();
if (cpus < minimum.cpus) too.push(`CPU cores: this server has ${cpus}. Auvyra needs at least 2.`);
try {
  const { blocks, bsize } = statfsSync(new URL("..", import.meta.url));
  if (blocks * bsize < minimum.disk) too.push(`Disk: this server's disk is ${gb(blocks * bsize)} GB. Auvyra needs at least 20 GB.`);
} catch {
  // A disk that can't be measured is left to the Docker build's own check.
}
if (too.length > 0) {
  console.error(["", "This server is too small to run Auvyra.", ...too.map((line) => `  - ${line}`), ""].join("\n"));
  console.error("Move to a bigger server, or resize this one, and run this again.");
  console.error("Nothing has been set up. See https://docs.auvyra.org/getting-started/requirements\n");
  process.exit(1);
}

const target = new URL("../.env", import.meta.url);
const example = new URL("../.env.example", import.meta.url);

const hex = (bytes) => randomBytes(bytes).toString("hex");
const values = {
  ENCRYPTION_KEY: hex(32),
  SETUP_TOKEN: hex(24),
  MONGO_ROOT_PASSWORD: hex(24),
  POSTGRES_PASSWORD: hex(24),
  MYSQL_PASSWORD: hex(24),
  MYSQL_ROOT_PASSWORD: hex(24),
  MARIADB_PASSWORD: hex(24),
  MARIADB_ROOT_PASSWORD: hex(24),
};

if (existsSync(target)) {
  const current = readFileSync(target, "utf8");
  const missing = Object.keys(values).filter((name) => !new RegExp(`^${name}=.+`, "m").test(current));
  if (missing.length === 0) {
    console.error(".env already exists. Delete it first if you really want new secrets.");
    console.error("Warning: a new ENCRYPTION_KEY makes stored integration credentials unreadable.");
    process.exit(1);
  }
  appendFileSync(target, `\n${missing.map((name) => `${name}=${values[name]}`).join("\n")}\n`);
  chmodSync(target, 0o600);
  console.log(`Added to .env: ${missing.join(", ")}`);
  process.exit(0);
}

const output = readFileSync(example, "utf8").replace(
  new RegExp(`^(${Object.keys(values).join("|")})=.*$`, "gm"),
  (_, name) => `${name}=${values[name]}`,
);

writeFileSync(target, output, { mode: 0o600 });
console.log(".env created with fresh secrets.");
console.log(`Your setup token is: ${values.SETUP_TOKEN}`);
