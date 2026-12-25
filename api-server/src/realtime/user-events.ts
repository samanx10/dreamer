import type { Server } from 'socket.io';
import { createResilientRedisClient, redis } from '../lib/redis';
import { logger } from '../lib/logger';

/**
 * Pushes to one signed-in user's open tabs, whichever API process holds their
 * sockets. The publisher (often the notification worker) goes through Redis
 * pub/sub, and every process forwards to its own `user:{userId}` room. Sockets
 * join that room on connect from their verified access token
 * (socket.server.ts); a client can't ask for one.
 *
 * Best effort by design: whatever is pushed here is also readable over REST.
 */

const USER_EVENTS_CHANNEL = 'user-events';

export function userRoomFor(userId: string): string {
  return `user:${userId}`;
}

export function publishUserEvent(userId: string, event: string, data: unknown): void {
  redis
    .publish(USER_EVENTS_CHANNEL, JSON.stringify({ userId, event, data }))
    .catch((err) => logger.warn('Could not push a live update, the client will catch up on its next load', { userId, event, err }));
}

export function startUserEventRelay(io: Server): void {
  const subscriber = createResilientRedisClient('user-events');
  subscriber.on('message', (_channel, raw) => {
    try {
      const { userId, event, data } = JSON.parse(raw) as { userId: string; event: string; data: unknown };
      io.to(userRoomFor(userId)).emit(event, data);
    } catch (err) {
      logger.warn('Ignored a malformed user event', { err });
    }
  });
  // ioredis re-subscribes by itself after a reconnect.
  subscriber
    .subscribe(USER_EVENTS_CHANNEL)
    .catch((err) => logger.error('Could not subscribe to user events, live updates are off in this process', { err }));
}
