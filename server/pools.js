import fs from "node:fs";
import path from "node:path";
import { SLOT_ACCEPT } from "../shared/positions.js";

const PLAYER_POSITIONS = new Set(
  Object.values(SLOT_ACCEPT)
    .flat()
    .filter((position) => position !== "LWB" && position !== "RWB"),
);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function attachClues(players, clues) {
  const byId = new Map(clues.map((clue) => [clue.id, clue.clue]));
  return players.map((player) => ({
    ...player,
    clue: byId.get(player.id) || null,
  }));
}

function warnOnPlayers(label, players) {
  const ids = new Set();
  for (const player of players) {
    if (ids.has(player.id)) console.warn(`[pool] duplicate id ${player.id} in ${label}`);
    ids.add(player.id);
    if (!player.name || !player.mainPosition || !Array.isArray(player.positions)) {
      console.warn(`[pool] ${label} player is missing fields`, player?.id);
    }
    for (const position of player.positions || []) {
      if (!PLAYER_POSITIONS.has(position)) {
        console.warn(`[pool] ${player.name} has unknown position ${position}`);
      }
    }
    if (!["Star", "Good", "Semi-decent"].includes(player.tier)) {
      console.warn(`[pool] ${player.name} has unknown tier ${player.tier}`);
    }
    if (!Number.isInteger(player.rating)) {
      console.warn(`[pool] ${player.name} is missing an EA FC rating`);
    }
  }
}

export function loadPools(dataDir) {
  const current = attachClues(
    readJson(path.join(dataDir, "current-players.json")),
    readJson(path.join(dataDir, "clues.json")),
  );
  const past = attachClues(
    readJson(path.join(dataDir, "past-present-players.json")),
    readJson(path.join(dataDir, "clues.json")),
  );
  warnOnPlayers("current", current);
  warnOnPlayers("past & present", past);
  return { current, past };
}

export function loadHistory(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    const games = Array.isArray(parsed.games) ? parsed.games : [];
    return games.slice(-6);
  } catch {
    return [];
  }
}

export function historyCounts(games) {
  const counts = {};
  for (const game of games) {
    for (const id of game.playerIds || []) {
      counts[id] = (counts[id] || 0) + 1;
    }
  }
  return counts;
}

export function rememberGame(file, games, entry) {
  const next = [...games, entry].slice(-6);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ games: next }, null, 2) + "\n");
  fs.renameSync(temporary, file);
  return next;
}
