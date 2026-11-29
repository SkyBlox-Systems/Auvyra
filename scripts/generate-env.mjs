#!/usr/bin/env node
// Creates a .env with strong random secrets. An existing file keeps what it has
// and gains only the secrets it lacks, such as a password for a new database engine.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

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
