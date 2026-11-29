import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { MongoClient } from "mongodb";
import { createConnection, type RowDataPacket } from "mysql2/promise";
import postgres from "postgres";
import { databaseUrl, engine } from "./environment";

/** MySQL, MariaDB and SQLite take the same SQL here, apart from how they store a date. */
interface SharedSql {
  run: (statement: string, values?: unknown[]) => Promise<void>;
  rows: (statement: string, values?: unknown[]) => Promise<Record<string, unknown>[]>;
  date: (value: Date) => unknown;
  close: () => Promise<void>;
}

const mysqlUrl = () => databaseUrl().replace(/^mariadb:/, "mysql:");
const sqliteFile = () => databaseUrl().replace(/^file:/, "");

async function openShared(): Promise<SharedSql> {
  if (engine === "sqlite") {
    const database = new DatabaseSync(sqliteFile());
    return {
      run: (statement, values = []) => {
        database.prepare(statement).run(...(values as SQLInputValue[]));
        return Promise.resolve();
      },
      rows: (statement, values = []) => Promise.resolve(database.prepare(statement).all(...(values as SQLInputValue[]))),
      date: (value) => value.getTime(),
      close: () => {
        database.close();
        return Promise.resolve();
      },
    };
  }
  const connection = await createConnection({ uri: mysqlUrl(), dateStrings: true, timezone: "Z" });
  return {
    run: async (statement, values = []) => {
      await connection.query(statement, values);
    },
    rows: async (statement, values = []) => (await connection.query<RowDataPacket[]>(statement, values))[0],
    date: (value) => value.toISOString().slice(0, 23).replace("T", " "),
    close: () => connection.end(),
  };
}

interface Work<T> {
  mongodb: (client: MongoClient) => Promise<T>;
  postgresql: (sql: postgres.Sql) => Promise<T>;
  shared: (sql: SharedSql) => Promise<T>;
}

/** Direct database access, for what the product has no screen for yet. */
async function withDatabase<T>(work: Work<T>): Promise<T> {
  if (engine === "postgresql") {
    const sql = postgres(databaseUrl(), { onnotice: () => undefined });
    try {
      return await work.postgresql(sql);
    } finally {
      await sql.end();
    }
  }
  if (engine === "mongodb") {
    const client = await new MongoClient(databaseUrl()).connect();
    try {
      return await work.mongodb(client);
    } finally {
      await client.close();
    }
  }
  const sql = await openShared();
  try {
    return await work.shared(sql);
  } finally {
    await sql.close();
  }
}

export async function resetDatabase(): Promise<void> {
  if (engine === "sqlite") {
    for (const suffix of ["", "-wal", "-shm"]) await rm(`${sqliteFile()}${suffix}`, { force: true });
    return;
  }
  if (engine === "mysql" || engine === "mariadb") {
    const url = new URL(mysqlUrl());
    const name = url.pathname.slice(1);
    url.pathname = "/";
    const connection = await createConnection({ uri: url.href, multipleStatements: true });
    await connection.query(`DROP DATABASE IF EXISTS \`${name}\`; CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4;`);
    await connection.end();
    return;
  }
  return withDatabase({
    mongodb: async (client) => {
      await client.db().dropDatabase();
    },
    postgresql: async (sql) => {
      await sql.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    },
    shared: () => Promise.resolve(),
  });
}

export function setOwnerRole(role: string): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("users").updateOne({}, { $set: { role } });
    },
    postgresql: async (sql) => {
      await sql`UPDATE users SET role = ${role}`;
    },
    shared: (sql) => sql.run("UPDATE users SET role = ?", [role]),
  });
}

/** Removes everyone's two-factor sign-in, as if it had never been set up. */
export function clearTwoFactor(): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("settings").deleteMany({ key: "security.two_factor" });
    },
    postgresql: async (sql) => {
      await sql`DELETE FROM settings WHERE key = 'security.two_factor'`;
    },
    // Backticks, because KEY is a reserved word in MySQL. SQLite accepts them too.
    shared: (sql) => sql.run("DELETE FROM settings WHERE `key` = ?", ["security.two_factor"]),
  });
}

/** Stores a body directly, to prove rendering is safe even if bad data reaches the database. */
export function setNewsBody(slug: string, body: string): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("news").updateOne({ slug }, { $set: { body } });
    },
    postgresql: async (sql) => {
      await sql`UPDATE news SET body = ${body} WHERE slug = ${slug}`;
    },
    shared: (sql) => sql.run("UPDATE news SET body = ? WHERE slug = ?", [body, slug]),
  });
}

export function setAllPostImages(url: string): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("news").updateMany({}, { $set: { featuredImageUrl: url } });
      await client.db().collection("articles").updateMany({}, { $set: { featuredImageUrl: url } });
    },
    postgresql: async (sql) => {
      await sql`UPDATE news SET featured_image_url = ${url}`;
      await sql`UPDATE articles SET featured_image_url = ${url}`;
    },
    shared: async (sql) => {
      await sql.run("UPDATE news SET featured_image_url = ?", [url]);
      await sql.run("UPDATE articles SET featured_image_url = ?", [url]);
    },
  });
}

/** Copies a news post, for pagination, without writing a dozen through the editor. */
export function addNewsCopies(slug: string, count: number): Promise<void> {
  const copies = Array.from({ length: count }, (_, index) => ({ id: randomUUID(), slug: `archive-${index}`, title: `Archive ${index}` }));
  return withDatabase({
    mongodb: async (client) => {
      const news = client.db().collection<{ _id: string; slug: string }>("news");
      const source = await news.findOne({ slug });
      await news.insertMany(copies.map(({ id, ...copy }) => ({ ...source!, _id: id, ...copy })));
    },
    postgresql: async (sql) => {
      const [source] = await sql<Record<string, unknown>[]>`SELECT * FROM news WHERE slug = ${slug}`;
      for (const copy of copies) {
        const row = JSON.parse(JSON.stringify({ ...source, ...copy }, (_key, value) => value ?? null)) as Record<string, string>;
        await sql`INSERT INTO news ${sql(row)}`;
      }
    },
    shared: async (sql) => {
      const [source] = await sql.rows("SELECT * FROM news WHERE slug = ?", [slug]);
      for (const copy of copies) {
        const row = { ...source, ...copy };
        await sql.run(`INSERT INTO news (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`, Object.values(row));
      }
    },
  });
}

/** Removes a post behind the product's back, so importing has something to bring back. */
export function deleteNews(slug: string): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("news").deleteOne({ slug });
    },
    postgresql: async (sql) => {
      await sql`DELETE FROM news WHERE slug = ${slug}`;
    },
    shared: (sql) => sql.run("DELETE FROM news WHERE slug = ?", [slug]),
  });
}

export function addListenerSamples(listeners: number[]): Promise<void> {
  const now = Date.now();
  const rows = listeners.map((count, index) => ({ id: randomUUID(), listeners: count, createdAt: new Date(now - (listeners.length - index) * 300_000) }));
  return withDatabase({
    mongodb: async (client) => {
      const station = await client.db().collection<{ _id: string }>("stations").findOne({});
      await client.db().collection<{ _id: string }>("listener_samples").insertMany(rows.map(({ id, ...row }) => ({ _id: id, stationId: station!._id, ...row })));
    },
    postgresql: async (sql) => {
      const [station] = await sql<{ id: string }[]>`SELECT id FROM stations LIMIT 1`;
      for (const row of rows) {
        await sql`INSERT INTO listener_samples (id, station_id, listeners, created_at) VALUES (${row.id}, ${station!.id}, ${row.listeners}, ${row.createdAt})`;
      }
    },
    shared: async (sql) => {
      const [station] = await sql.rows("SELECT id FROM stations LIMIT 1");
      for (const row of rows) await sql.run("INSERT INTO listener_samples (id, station_id, listeners, created_at) VALUES (?, ?, ?, ?)", [row.id, station!.id, row.listeners, sql.date(row.createdAt)]);
    },
  });
}

/** The song log normally fills up a track at a time. */
export function addTrackPlays(plays: { title: string; artist: string; hoursAgo: number }[]): Promise<void> {
  const now = Date.now();
  const rows = plays.map(({ title, artist, hoursAgo }) => ({ id: randomUUID(), trackKey: `${artist}-${title}`.toLowerCase().slice(0, 64), title, artist, playedAt: new Date(now - hoursAgo * 3_600_000) }));
  return withDatabase({
    mongodb: async (client) => {
      const station = await client.db().collection<{ _id: string }>("stations").findOne({});
      await client.db().collection<{ _id: string }>("track_plays").insertMany(rows.map(({ id, ...row }) => ({ _id: id, stationId: station!._id, art: null, isRequest: false, createdAt: new Date(), ...row })));
    },
    postgresql: async (sql) => {
      const [station] = await sql<{ id: string }[]>`SELECT id FROM stations LIMIT 1`;
      for (const row of rows) {
        await sql`INSERT INTO track_plays (id, station_id, track_key, title, artist, art, played_at, is_request, created_at) VALUES (${row.id}, ${station!.id}, ${row.trackKey}, ${row.title}, ${row.artist}, NULL, ${row.playedAt}, false, now())`;
      }
    },
    shared: async (sql) => {
      const [station] = await sql.rows("SELECT id FROM stations LIMIT 1");
      for (const row of rows) {
        await sql.run("INSERT INTO track_plays (id, station_id, track_key, title, artist, art, played_at, is_request, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, 0, ?)", [row.id, station!.id, row.trackKey, row.title, row.artist, sql.date(row.playedAt), sql.date(new Date())]);
      }
    },
  });
}

export function setPresenterStatus(slug: string, status: string): Promise<void> {
  return withDatabase({
    mongodb: async (client) => {
      await client.db().collection("presenters").updateOne({ slug }, { $set: { status } });
    },
    postgresql: async (sql) => {
      await sql`UPDATE presenters SET status = ${status} WHERE slug = ${slug}`;
    },
    shared: (sql) => sql.run("UPDATE presenters SET status = ? WHERE slug = ?", [status, slug]),
  });
}
