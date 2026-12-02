import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
// HOST=127.0.0.1 keeps the server private to this machine (e.g. behind a tunnel); unset listens on all interfaces.
const host = process.env.HOST || undefined;
const { server } = createApp(process.env.DB_PATH ?? 'daggerspire.db');
server.listen(port, host, () => console.log(`DaggerSpire server on http://${host ?? 'localhost'}:${port}`));
