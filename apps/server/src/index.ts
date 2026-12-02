import { createApp } from './app.ts';

const port = Number(process.env.PORT ?? 8787);
const { server } = createApp(process.env.DB_PATH ?? 'daggerspire.db');
server.listen(port, () => console.log(`DaggerSpire server on http://localhost:${port}`));
