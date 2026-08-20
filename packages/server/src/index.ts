import { defineServer, defineRoom } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import cors from 'cors';
import express from 'express';
import { DEFAULT_WS_PORT } from '@warday/shared';
import { ArenaRoom } from './rooms/ArenaRoom.js';

const port = Number(process.env.PORT ?? DEFAULT_WS_PORT);

export const server = defineServer({
  rooms: {
    arena: defineRoom(ArenaRoom),
  },
  transport: new WebSocketTransport(),
  express: (app) => {
    app.use(cors());
    app.use(express.json());
    app.get('/health', (_req, res) => {
      res.json({ ok: true, service: 'warday-server' });
    });
  },
});

await server.listen(port);
console.log(`[warday] Colyseus listening on http://localhost:${port}`);
