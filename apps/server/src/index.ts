import { createApp, VERSION } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
// HOST=127.0.0.1 keeps the server private to this machine (e.g. behind a tunnel); unset listens on all interfaces.
const host = process.env.HOST || undefined;
const { server, close } = createApp({ dbPath: process.env.DB_PATH, dataDir: process.env.DATA_DIR ?? './data' });
server.listen(port, host, () => console.log(`DaggerSpire server ${VERSION} on http://${host ?? 'localhost'}:${port}`));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { close(); process.exit(0); });
