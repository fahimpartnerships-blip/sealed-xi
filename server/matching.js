import { playerFitsRole } from "../shared/positions.js";

export function isLegendPlayer(player) {
  return String(player?.type || "").startsWith("Legend");
}

function matchAll(slots, players, legendOnly) {
  if (slots.length === 0) return true;
  if (players.length < slots.length) return false;

  const adj = Array.from({ length: slots.length }, () => []);
  const legend = legendOnly ? players.map(isLegendPlayer) : null;
  for (let pi = 0; pi < players.length; pi++) {
    const positions = players[pi].positions;
    for (let si = 0; si < slots.length; si++) {
      if (legendOnly && legendOnly[si] && !legend[pi]) continue;
      if (playerFitsRole(positions, slots[si].role)) adj[si].push(pi);
    }
  }

  const matchPlayer = new Int32Array(players.length).fill(-1);

  function dfs(si, seen) {
    const options = adj[si];
    for (let i = 0; i < options.length; i++) {
      const pi = options[i];
      if (seen[pi]) continue;
      seen[pi] = 1;
      const previous = matchPlayer[pi];
      if (previous === -1 || dfs(previous, seen)) {
        matchPlayer[pi] = si;
        return true;
      }
    }
    return false;
  }

  for (let si = 0; si < slots.length; si++) {
    if (!dfs(si, new Uint8Array(players.length))) return false;
  }
  return true;
}

/**
 * True when every slot can be given a different player.
 * Slots: { key, role, playerId? }. Players: { id, positions, type? }.
 * options.caps (Map of playerId -> how many more current players that owner may start):
 * an owner with more open slots than allowance must fill the rest of them with legends or heroes.
 */
export function canMatchAll(slots, players, options = {}) {
  const caps = options.caps;
  if (!caps) return matchAll(slots, players, null);
  if (!matchAll(slots, players, null)) return false;

  const byOwner = new Map();
  slots.forEach((slot, index) => {
    if (!byOwner.has(slot.playerId)) byOwner.set(slot.playerId, []);
    byOwner.get(slot.playerId).push(index);
  });
  const needs = [];
  for (const [owner, indexes] of byOwner) {
    const allowance = caps.has(owner) ? caps.get(owner) : Infinity;
    if (allowance < indexes.length) needs.push({ indexes, legends: indexes.length - allowance });
  }
  if (!needs.length) return true;

  // Fewest legends first, so the scarce spots are the ones allowed to take a current player.
  const roleScarcity = new Map();
  const legendPlayers = players.filter(isLegendPlayer);
  for (const slot of slots) {
    if (!roleScarcity.has(slot.role)) {
      roleScarcity.set(slot.role, legendPlayers.filter((player) => playerFitsRole(player.positions, slot.role)).length);
    }
  }
  const attempt = (order) => {
    const legendOnly = new Array(slots.length).fill(false);
    for (const need of needs) {
      const ranked = order(need.indexes);
      // The first (allowance) spots may take a current player; the rest must be legends or heroes.
      for (const index of ranked.slice(ranked.length - need.legends)) legendOnly[index] = true;
    }
    return matchAll(slots, players, legendOnly);
  };
  // ranked: scarce-for-legends first (they're the ones allowed a current player).
  if (attempt((indexes) => indexes.slice().sort((a, b) => roleScarcity.get(slots[a].role) - roleScarcity.get(slots[b].role)))) return true;
  for (let round = 0; round < 24; round++) {
    const ok = attempt((indexes) => {
      const copy = indexes.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
    if (ok) return true;
  }
  return false;
}
