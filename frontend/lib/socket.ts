import { io, type Socket } from "socket.io-client";
import { getAccessToken, refreshSession } from "./api-client";
import { SOCKET_URL } from "./config";

const MAX_RETRY_MS = 30_000;

/**
 * An authenticated socket to the API. Every (re)connect sends the current
 * access token. Socket.IO retries network failures itself, but gives up when
 * the server refuses the handshake, which is what happens after a laptop wakes
 * with an expired token: refresh the session and connect again.
 */
export function openSocket(): { socket: Socket; close: () => void } {
  const socket = io(SOCKET_URL, { auth: (send) => send({ token: getAccessToken() }) });
  let closed = false;
  let refusals = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function reconnect() {
    const outcome = await refreshSession().catch(() => null);
    // A definite "no session" is the sign-in page's business, not ours.
    if (closed || (outcome && !outcome.ok && outcome.status === 401)) return;
    socket.connect();
  }

  socket.on("connect", () => {
    refusals = 0;
  });
  socket.on("connect_error", () => {
    if (closed || socket.active) return;
    const delay = refusals === 0 ? 0 : Math.min(1000 * 2 ** refusals, MAX_RETRY_MS);
    refusals += 1;
    clearTimeout(timer);
    timer = setTimeout(() => void reconnect(), delay);
  });

  return {
    socket,
    close() {
      closed = true;
      clearTimeout(timer);
      socket.disconnect();
    },
  };
}
