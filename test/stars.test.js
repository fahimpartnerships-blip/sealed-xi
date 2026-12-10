import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { FORMATIONS } from "../shared/formations.js";
import { addPlayer, createGame, lockFormation } from "../server/engine.js";
import { canMatchAll } from "../server/matching.js";
import { loadPools } from "../server/pools.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const NAMES = ["Ann", "Bo", "Cy", "Dee", "Eve", "Fay"];

test("six players can fill every formation from both pools", () => {
  const pools = loadPools(dataDir);
  for (const [label, pool] of [["current", pools.current], ["past", pools.past]]) {
    for (const formation of FORMATIONS) {
      const slots = [];
      for (let player = 0; player < 6; player += 1) {
        formation.slots.forEach((slot, index) => {
          slots.push({ key: `${player}-${index}`, role: slot.role });
        });
      }
      assert.equal(canMatchAll(slots, pool), true, `${label} ${formation.name}`);
    }
  }
});

test("every draw lands on 6 to 9 stars per person", () => {
  const pools = loadPools(dataDir);
  const games = 500;
  for (const [label, pool] of [["current", pools.current], ["past", pools.past]]) {
    for (const count of [2, 3, 4, 5, 6]) {
      const distribution = {};
      for (let game = 0; game < games; game += 1) {
        const { state, host } = createGame({
          code: "STARS",
          mode: label === "past" ? "past" : "current",
          playerCount: count,
          hostName: NAMES[0],
          pool,
          historyCounts: game % 4 === 0 ? { [pool[game % pool.length].id]: 4 } : {},
          rng: Math.random,
        });
        for (let index = 1; index < count; index += 1) addPlayer(state, { name: NAMES[index] });
        state.players.forEach((player, index) => {
          lockFormation(state, player.id, FORMATIONS[(game + index) % FORMATIONS.length].id);
        });
        const per = state.offeredStars / count;
        distribution[per] = (distribution[per] || 0) + 1;
        assert.equal(Number.isInteger(per), true);
        assert.ok(per >= 6 && per <= 9, `${label} ${count}: ${per}`);
        assert.ok(state.mysteryCount <= 3);
        assert.ok(new Set(state.queue.map((lot) => lot.mainPosition)).size >= 4);
        void host;
      }
      console.log(`stars ${label} x${count}`, distribution);
    }
  }
});
