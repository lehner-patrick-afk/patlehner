import { createServer } from 'node:http';
import { loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { Repository } from './repository.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const repository = new Repository(db, { timeZone: config.timezone });
const requestListener = createApp({ repository, config });

const server = createServer(requestListener);

server.listen(config.port, config.host, () => {
  console.log(`ES-Futures-Research-Tool läuft auf http://${config.host}:${config.port}`);
  console.log(`Datenverzeichnis: ${config.dataDir}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
