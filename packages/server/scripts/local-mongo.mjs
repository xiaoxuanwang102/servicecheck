import { MongoMemoryServer } from 'mongodb-memory-server';
import { fileURLToPath } from 'node:url';

const systemBinary = fileURLToPath(
  new URL('../../../node_modules/.cache/mongodb-memory-server/mongod-arm64-darwin-6.0.14', import.meta.url),
);

const mongo = await MongoMemoryServer.create({
  binary: { systemBinary },
  instance: {
    port: 27217,
    dbName: 'chanl-eval',
    storageEngine: 'wiredTiger',
  },
});

console.log(`Local MongoDB ready at ${mongo.getUri('chanl-eval')}`);

async function shutdown() {
  await mongo.stop();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await new Promise(() => {});
