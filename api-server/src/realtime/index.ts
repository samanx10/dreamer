import type { Server as HttpServer } from 'node:http';
import { startLogRelay } from './log-relay';
import { createSocketServer } from './socket.server';
import { startUserEventRelay } from './user-events';

/**
 * Called once from src/index.ts at process boot, with the SAME http.Server
 * that Express listens on (see socket.server.ts).
 */
export async function startRealtimeGateway(httpServer: HttpServer): Promise<void> {
  const io = createSocketServer(httpServer);
  console.log('Realtime gateway attached to the main HTTP server');

  startUserEventRelay(io);
  await startLogRelay(io);
  console.log('Subscribed to deployment:* for log + status relay');
  closeGateway = () => io.close();
}

let closeGateway: (() => Promise<void>) | null = null;

/**
 * Shutdown: drop every socket so clients reconnect to the next instance.
 * Every open dashboard tab holds one, and http.Server.close() waits for them,
 * so without this the process only ends when the platform kills it.
 */
export async function stopRealtimeGateway(): Promise<void> {
  await closeGateway?.();
}
