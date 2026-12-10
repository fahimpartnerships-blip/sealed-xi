import { playerFitsRole } from "../shared/positions.js";

/**
 * True when every slot can be given a different player.
 * Slots: { key, role }. Players: { id, positions }.
 */
export function canMatchAll(slots, players) {
  if (slots.length === 0) return true;
  if (players.length < slots.length) return false;

  const adj = Array.from({ length: slots.length }, () => []);
  for (let pi = 0; pi < players.length; pi++) {
    const positions = players[pi].positions;
    for (let si = 0; si < slots.length; si++) {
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
