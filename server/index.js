import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server } from "socket.io";
import {
  GameError,
  addPlayer,
  advance,
  applyDisconnectTimeouts,
  auctionedIds,
  createGame,
  lockFormation,
  placePlayer,
  setConnected,
  submitBid,
  unlockFormation,
  viewFor,
} from "./engine.js";
import { historyCounts, loadHistory, loadPools, rememberGame } from "./pools.js";
import { nextBotMove, seatBots } from "./bots.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function messageOf(error) {
  if (error instanceof GameError) return error.message;
  console.error(error);
  return "Something went wrong at the table.";
}

function makeCode(rooms) {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  throw new GameError("Couldn't open a table. Try again.");
}

export function startServer({
  port = 0,
  host = "0.0.0.0",
  dataDir = path.join(root, "data"),
  historyPath = process.env.HISTORY_PATH || path.join(dataDir, "recent-games.json"),
  revealMs = Number(process.env.REVEAL_MS || 5600),
  disconnectMs = Number(process.env.DISCONNECT_MS || 60_000),
  botDelayScale = Number(process.env.BOT_DELAY_SCALE || 1),
  botAdvanceMs = Number(process.env.BOT_ADVANCE_MS || 2600),
} = {}) {
  const pools = loadPools(dataDir);
  let history = loadHistory(historyPath);
  const rooms = new Map();
  const socketToSeat = new Map();
  const socketsByPlayer = new Map();

  const app = express();
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      modes: {
        current: pools.current.length,
        past: pools.past.length,
      },
    });
  });

  const dist = path.join(root, "dist");
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      if (req.path.startsWith("/api") || req.path.startsWith("/socket.io")) return next();
      res.sendFile(path.join(dist, "index.html"), (error) => error && next());
    });
  }

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: false },
    connectionStateRecovery: { maxDisconnectionDuration: 120_000 },
  });

  function seatOf(socket) {
    return socketToSeat.get(socket.id) || null;
  }

  function emitAll(room) {
    for (const player of room.state.players) {
      const sockets = socketsByPlayer.get(player.id);
      if (!sockets) continue;
      const view = viewFor(room.state, player.id);
      for (const socket of sockets) socket.emit("state", view);
    }
  }

  function afterMutation(room) {
    room.lastActivity = Date.now();
    if (room.state.phase === "reveal") {
      if (!room.revealUntil) room.revealUntil = Date.now() + revealMs;
    } else {
      room.revealUntil = null;
    }
    emitAll(room);
    scheduleBots(room);
    if (room.state.phase === "results" && !room.historySaved) {
      room.historySaved = true;
      history = rememberGame(historyPath, history, {
        at: new Date().toISOString(),
        mode: room.state.mode,
        playerIds: auctionedIds(room.state),
      });
    }
  }

  /** Demo tables: let the bots take their next turn, one at a time, at a human pace. */
  function scheduleBots(room) {
    if (!room.state.demo) return;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    const state = room.state;
    const move = nextBotMove(state);
    let delay;
    let run;
    if (move) {
      delay = move.delay * botDelayScale;
      run = move.run;
    } else if (state.phase === "reveal") {
      // The human can tap Next any time. If they leave it, the table moves on after the reveal plays out.
      const humanHere = state.players.some((player) => !player.isBot && player.connected);
      if (!humanHere) return;
      delay = Math.max(0, (room.revealUntil || Date.now()) - Date.now()) + botAdvanceMs;
      run = () => {
        if (state.phase === "reveal") advance(state);
      };
    } else {
      return;
    }
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!rooms.has(room.code)) return;
      try {
        run();
      } catch (error) {
        console.error(error);
      }
      afterMutation(room);
    }, delay);
    room.botTimer.unref?.();
  }

  function bind(room, player, socket) {
    const existing = socketToSeat.get(socket.id);
    if (existing) {
      const set = socketsByPlayer.get(existing.playerId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) socketsByPlayer.delete(existing.playerId);
      }
    }
    socketToSeat.set(socket.id, { code: room.code, playerId: player.id });
    let set = socketsByPlayer.get(player.id);
    if (!set) {
      set = new Set();
      socketsByPlayer.set(player.id, set);
    }
    set.add(socket);
    socket.join(room.code);
    setConnected(room.state, player.id, true);
  }

  function release(socket) {
    const seat = socketToSeat.get(socket.id);
    if (!seat) return;
    socketToSeat.delete(socket.id);
    const set = socketsByPlayer.get(seat.playerId);
    if (set) {
      set.delete(socket);
      if (set.size === 0) {
        socketsByPlayer.delete(seat.playerId);
        const room = rooms.get(seat.code);
        if (room) {
          const stillThere = room.state.players.some((player) => player.id === seat.playerId);
          if (stillThere) {
            setConnected(room.state, seat.playerId, false, Date.now());
            afterMutation(room);
          }
        }
      }
    }
  }

  function findByToken(token) {
    if (!token || typeof token !== "string") return null;
    for (const room of rooms.values()) {
      const player = room.state.players.find((entry) => entry.token === token);
      if (player) return { room, player };
    }
    return null;
  }

  function withSeat(socket, ack, fn) {
    const seat = seatOf(socket);
    const room = seat && rooms.get(seat.code);
    if (!room) {
      ack?.({ ok: false, error: "You're not at a table." });
      return;
    }
    try {
      fn(room, seat.playerId);
      afterMutation(room);
      ack?.({ ok: true });
    } catch (error) {
      ack?.({ ok: false, error: messageOf(error) });
    }
  }

  io.on("connection", (socket) => {
    socket.on("resume", (body, ack) => {
      const found = findByToken(body?.token);
      if (!found) {
        ack?.({ ok: false, error: "No game saved on this phone." });
        return;
      }
      bind(found.room, found.player, socket);
      afterMutation(found.room);
      ack?.({ ok: true, token: found.player.token });
    });

    socket.on("createGame", (body, ack) => {
      try {
        const mode = body?.mode === "past" ? "past" : body?.mode === "current" ? "current" : null;
        if (!mode) throw new GameError("Pick a mode.");
        const code = makeCode(rooms);
        const demo = body?.demo === true;
        const { state, host } = createGame({
          demo,
          code,
          mode,
          playerCount: Number(body?.playerCount),
          hostName: body?.name,
          pool: mode === "past" ? pools.past : pools.current,
          historyCounts: historyCounts(history),
          disconnectMs,
          revealMs,
        });
        if (demo) seatBots(state);
        const room = {
          code,
          state,
          revealUntil: null,
          historySaved: false,
          lastActivity: Date.now(),
        };
        rooms.set(code, room);
        bind(room, host, socket);
        afterMutation(room);
        ack?.({ ok: true, token: host.token, code });
      } catch (error) {
        ack?.({ ok: false, error: messageOf(error) });
      }
    });

    socket.on("joinGame", (body, ack) => {
      try {
        const code = String(body?.code || "")
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");
        const room = rooms.get(code);
        if (!room) throw new GameError("No table with that password.");
        const player = addPlayer(room.state, { name: body?.name });
        bind(room, player, socket);
        afterMutation(room);
        ack?.({ ok: true, token: player.token, code });
      } catch (error) {
        ack?.({ ok: false, error: messageOf(error) });
      }
    });

    socket.on("lockFormation", (body, ack) => {
      withSeat(socket, ack, (room, playerId) => lockFormation(room.state, playerId, body?.formationId));
    });

    socket.on("unlockFormation", (_body, ack) => {
      withSeat(socket, ack, (room, playerId) => unlockFormation(room.state, playerId));
    });

    socket.on("submitBid", (body, ack) => {
      withSeat(socket, ack, (room, playerId) => submitBid(room.state, playerId, body?.amount));
    });

    socket.on("placePlayer", (body, ack) => {
      withSeat(socket, ack, (room, playerId) => placePlayer(room.state, playerId, body?.slotId));
    });

    socket.on("nextPlayer", (_body, ack) => {
      withSeat(socket, ack, (room) => {
        if (room.state.phase === "reveal") advance(room.state);
      });
    });

    socket.on("leave", (_body, ack) => {
      const seat = seatOf(socket);
      release(socket);
      if (seat) {
        const room = rooms.get(seat.code);
        if (room && (room.state.phase === "lobby" || room.state.phase === "results")) {
          if (room.state.phase === "lobby") {
            room.state.players = room.state.players.filter((player) => player.id !== seat.playerId);
            if (room.state.players.length === 0) rooms.delete(room.code);
            else {
              room.state.phase = "lobby";
              afterMutation(room);
            }
          }
        }
      }
      ack?.({ ok: true });
    });

    socket.on("disconnect", () => release(socket));
  });

  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      let changed = false;
      try {
        if (applyDisconnectTimeouts(room.state, now)) changed = true;
      } catch (error) {
        console.error(error);
      }
      if (changed) afterMutation(room);
      if (now - room.lastActivity > 6 * 60 * 60 * 1000) rooms.delete(room.code);
    }
  }, 250);
  timer.unref?.();

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const address = server.address();
      resolve({
        server,
        io,
        port: address.port,
        rooms,
        close: () =>
          new Promise((done) => {
            clearInterval(timer);
            for (const room of rooms.values()) if (room.botTimer) clearTimeout(room.botTimer);
            io.close();
            server.close(() => done());
          }),
      });
    });
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  startServer({ port, host: "0.0.0.0" }).then(({ port: listening }) => {
    console.log(`Sealed XI listening on http://0.0.0.0:${listening}`);
  });
}
