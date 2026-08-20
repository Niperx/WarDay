import { Client } from '@colyseus/sdk';
import { ArenaState, DEFAULT_WS_PORT } from '@warday/shared';
import { ArenaRenderer } from './ArenaRenderer.js';

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? `http://${window.location.hostname}:${DEFAULT_WS_PORT}`;

async function main() {
  const host = document.getElementById('app');
  const onlineEl = document.getElementById('online');
  const aliveEl = document.getElementById('alive');
  if (!host || !onlineEl || !aliveEl) {
    throw new Error('Arena DOM nodes missing');
  }

  const renderer = await ArenaRenderer.create(host);

  const client = new Client(SERVER_URL);
  const room = await client.joinOrCreate<ArenaState>('arena', { role: 'arena' });

  room.onStateChange((state) => {
    renderer.syncState(state);
    onlineEl.textContent = String(state.onlineCount);
    aliveEl.textContent = String(state.aliveCount);
  });

  console.info('[warday:arena] connected', room.roomId);
}

main().catch((error) => {
  console.error('[warday:arena] failed to start', error);
  const host = document.getElementById('app');
  if (host) {
    host.innerHTML =
      '<p style="color:#f66;font-family:monospace;padding:24px">Не удалось подключиться к серверу. Запустите pnpm dev в корне проекта.</p>';
  }
});
