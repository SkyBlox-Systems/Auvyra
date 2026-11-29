import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createDatabase } from "../../index";
import { describeDatabaseContract } from "../../repositories/contract-suite";
import type { DatabaseAdapter } from "../../interfaces/adapter";

/**
 * Set TEST_MONGODB_URL to run against a real server; otherwise an ephemeral one
 * starts. The suite wipes its data, so it always uses its own database name.
 */
const DATABASE = "auvyra-contract";
const externalUrl = process.env.TEST_MONGODB_URL;

function testDatabaseUrl(server: string): string {
  const url = new URL(server);
  url.pathname = `/${DATABASE}`;
  return url.href;
}

let memoryServer: MongoMemoryServer | undefined;
let url: string;
let admin: MongoClient;
let adapter: DatabaseAdapter;

const secret = "s3cret-password";

describeDatabaseContract("mongodb", {
  unreachableSecret: secret,

  async setup() {
    if (externalUrl) {
      url = testDatabaseUrl(externalUrl);
    } else {
      memoryServer = await MongoMemoryServer.create();
      url = memoryServer.getUri(DATABASE);
    }
    admin = await new MongoClient(url).connect();
    adapter = await createDatabase({ provider: "mongodb", url });
    await adapter.connect();
    await adapter.initialize();
    return adapter;
  },

  async reset() {
    const collections = await admin.db(DATABASE).listCollections().toArray();
    await Promise.all(
      collections
        .filter(({ name }) => name !== "_migrations")
        .map(({ name }) => admin.db(DATABASE).collection(name).deleteMany({})),
    );
  },

  async teardown() {
    await adapter.disconnect();
    await admin.close();
    await memoryServer?.stop();
  },

  async unreachable() {
    const { createMongoAdapter } = await import("./index");
    return createMongoAdapter({
      url: `mongodb://auvyra:${secret}@127.0.0.1:1/auvyra`,
      serverSelectionTimeoutMS: 300,
    });
  },
});
