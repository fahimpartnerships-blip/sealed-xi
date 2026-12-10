import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { FORMATIONS } from "../shared/formations.js";
import {
  MAX_CURRENT_IN_XI,
  addPlayer,
  advance,
  createGame,
  currentLot,
  currentsInXI,
  isLegend,
  lockFormation,
  placePlayer,
  submitBid,
  viewFor,
} from "../server/engine.js";
import { chooseBid } from "../server/bots.js";
import { loadPools } from "../server/pools.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const NAMES = ["Ada", "Bob", "Cyd", "Dee", "Eve", "Fay"];

function plain(id, role, extras = {}) {
  return {
    id,
    name: extras.name || "Player " + id,
    type: extras.type || "Current",
    club: "Test FC",
    era: "Now",
    nationality: "England",
    mainPosition: role,
    otherPositions: [],
    positions: [role],
    rating: extras.rating ?? 80,
    tier: extras.tier || "Good",
    clue: null,
  };
}

function smallPool() {
  const needs = { GK: 3, LB: 3, CB: 6, RB: 3, LM: 3, CM: 6, RM: 3, ST: 6, CAM: 2 };
  const pool = [];
  for (const [role, count] of Object.entries(needs)) {
    for (let i = 0; i < count; i++) pool.push(plain(role + "-" + i, role, { rating: 70 + i }));
  }
  return pool;
}

function everyoneFull(state) {
  return state.players.every((p) => p.slots.every((slot) => slot.player));
}

test("one re-bid only: a second tie discards the player and the auction moves on", () => {
  const { state, host } = createGame({ code: "TIE01", mode: "current", playerCount: 2, hostName: "Ada", pool: smallPool(), rng: () => 0.2 });
  const bob = addPlayer(state, { name: "Bob" });
  for (const person of [host, bob]) lockFormation(state, person.id, "442");
  const first = currentLot(state);
  const budgets = state.players.map((p) => p.budget);

  submitBid(state, host.id, 12);
  submitBid(state, bob.id, 12);
  assert.equal(state.reveal.kind, "tie");
  advance(state);
  assert.equal(state.phase, "bidding");
  assert.equal(state.tie.amount, 12);
  assert.throws(() => submitBid(state, host.id, 12), /more than/);
  submitBid(state, host.id, 13);
  submitBid(state, bob.id, 13);

  assert.equal(state.phase, "reveal");
  assert.equal(state.reveal.kind, "discard");
  assert.equal(state.reveal.winnerId, null);
  assert.match(state.reveal.note, /Nobody gets him/);
  assert.deepEqual(state.players.map((p) => p.budget), budgets);
  assert.equal(state.players.every((p) => p.slots.every((slot) => !slot.player) && p.bench.length === 0), true);
  assert.equal(state.usedIds.has(first.id), true);
  assert.equal(viewFor(state, host.id).auctionNumber, 1);

  advance(state);
  assert.equal(state.phase, "bidding");
  assert.equal(state.tie, null);
  assert.notEqual(currentLot(state).id, first.id);
  assert.equal(viewFor(state, host.id).auctionNumber, 2);
  assert.equal(viewFor(state, host.id).minBid, 1);
});

test("a re-bid that breaks the tie still wins normally", () => {
  const { state, host } = createGame({ code: "TIE02", mode: "current", playerCount: 2, hostName: "Ada", pool: smallPool(), rng: () => 0.2 });
  const bob = addPlayer(state, { name: "Bob" });
  for (const person of [host, bob]) lockFormation(state, person.id, "442");
  submitBid(state, host.id, 5);
  submitBid(state, bob.id, 5);
  advance(state);
  submitBid(state, host.id, 6);
  submitBid(state, bob.id, 9);
  assert.equal(state.reveal.kind, "win");
  assert.equal(state.reveal.winnerId, bob.id);
});

function playOut({ mode, count, pickSlot = (opts) => opts[0], bidder }) {
  const pool = loadPools(dataDir)[mode];
  const { state, host } = createGame({ code: "SIM01", mode, playerCount: count, hostName: NAMES[0], pool, rng: Math.random });
  const people = [host];
  for (let i = 1; i < count; i++) people.push(addPlayer(state, { name: NAMES[i] }));
  people.forEach((p, i) => {
    p.botStyle = { aggression: 0.7 + Math.random() * 0.7, starLove: 1.2 + Math.random() * 1.2 };
    lockFormation(state, p.id, FORMATIONS[Math.floor(Math.random() * FORMATIONS.length)].id);
  });
  const stats = { discards: 0, ties: 0, capBenches: 0, lots: 0, extraLotsAfterFull: 0, deck: state.queue.length, deckLegends: state.queue.filter(isLegend).length, stars: state.offeredStars };
  let steps = 0;
  while (state.phase !== "results") {
    if (++steps > 4000) throw new Error("stuck in " + state.phase);
    if (state.phase === "reveal") {
      if (state.reveal.kind === "discard") stats.discards++;
      if (state.reveal.kind === "tie") stats.ties++;
      if (state.reveal.placement?.reason === "currentCap") stats.capBenches++;
      advance(state);
      continue;
    }
    if (state.phase === "placement") {
      const player = state.players.find((p) => p.id === state.placement.playerId);
      const opts = player.slots.filter((slot) => state.placement.slotIds.includes(slot.slotId));
      placePlayer(state, player.id, pickSlot(opts).slotId);
      continue;
    }
    // bidding: the auction must never open another player once every starting 11 is complete
    assert.equal(everyoneFull(state), false, "auction continued after every XI was full");
    stats.lots = state.lotIndex + 1;
    for (const person of people) {
      if (state.phase !== "bidding") break;
      const view = viewFor(state, person.id);
      if (!view.youMustBid) continue;
      const amount = bidder ? bidder(state, person) : chooseBid(state, person);
      submitBid(state, person.id, Math.max(view.minBid, Math.min(amount, person.budget)));
    }
  }
  assert.equal(everyoneFull(state), true);
  return { state, people, stats };
}

test("Past and present: every finished XI has at least 7 legends or heroes and the game ends when all XIs are full", () => {
  const counts = {};
  let games = 0;
  let totalLegendLots = 0;
  let totalLots = 0;
  let deckL = 0;
  let deckN = 0;
  let discards = 0;
  let capBenches = 0;
  for (const count of [2, 3, 4, 5, 6]) {
    for (let g = 0; g < 8; g++) {
      const { state, people, stats } = playOut({ mode: "past", count, pickSlot: g % 2 ? (o) => o[o.length - 1] : (o) => o[0] });
      games++;
      for (const person of people) {
        const legends = person.slots.filter((slot) => isLegend(slot.player)).length;
        assert.equal(person.slots.length, 11);
        assert.ok(legends >= 7, person.name + " finished with only " + legends + " legends/heroes");
        assert.ok(currentsInXI(person) <= MAX_CURRENT_IN_XI);
        counts[legends] = (counts[legends] || 0) + 1;
      }
      const offered = state.queue.slice(0, state.lotIndex + 1);
      totalLegendLots += offered.filter(isLegend).length;
      totalLots += offered.length;
      deckL += stats.deckLegends;
      deckN += stats.deck;
      discards += stats.discards;
      capBenches += stats.capBenches;
      assert.ok(state.result.winnerIds.length >= 1);
      const view = viewFor(state, people[0].id);
      assert.equal(view.phase, "results");
      assert.equal(view.results.teams.length, count);
    }
  }
  console.log("past sims: " + games + " games; legends in finished XIs " + JSON.stringify(counts));
  console.log("past sims: auctioned lots " + totalLots + ", legends " + totalLegendLots + " (" + Math.round((100 * totalLegendLots) / totalLots) + "%); opening deck " + deckL + "/" + deckN + " (" + Math.round((100 * deckL) / deckN) + "%); discards " + discards + "; current players benched by the cap " + capBenches);
});

test("Current players mode still ends the moment every XI is full, with no legends", () => {
  for (const count of [2, 4, 6]) {
    const { state, people } = playOut({ mode: "current", count });
    assert.equal(people.every((p) => p.slots.every((slot) => slot.player && !isLegend(slot.player))), true);
    assert.equal(state.phase, "results");
  }
});

test("Past and present: a fifth current player cannot take a starting spot and goes to the bench", () => {
  const pool = loadPools(dataDir).past;
  const { state, host } = createGame({ code: "CAP01", mode: "past", playerCount: 2, hostName: "Ada", pool, rng: Math.random });
  const bob = addPlayer(state, { name: "Bob" });
  for (const person of [host, bob]) lockFormation(state, person.id, "442");
  // Give Ada four current players in her XI directly.
  const currents = pool.filter((p) => !isLegend(p) && !state.usedIds.has(p.id));
  const need = ["GK", "CB", "CB", "LB"];
  need.forEach((role) => {
    const slot = host.slots.find((entry) => entry.role === role && !entry.player);
    const card = currents.find((p) => p.mainPosition === role && !state.usedIds.has(p.id));
    slot.player = { ...card, paid: 1 };
    state.usedIds.add(card.id);
  });
  assert.equal(currentsInXI(host), 4);
  // Force a current striker to be up next.
  const striker = pool.find((p) => !isLegend(p) && p.mainPosition === "ST" && !state.usedIds.has(p.id));
  const lot = state.queue[state.lotIndex];
  Object.assign(lot, { id: striker.id, name: striker.name, type: striker.type, positions: striker.positions, mainPosition: "ST", otherPositions: [], mystery: false, clue: null });
  const before = host.slots.filter((slot) => slot.player).length;
  submitBid(state, host.id, 50);
  submitBid(state, bob.id, 1);
  assert.equal(state.reveal.winnerId, host.id);
  assert.equal(state.reveal.placement.type, "bench");
  assert.equal(state.reveal.placement.reason, "currentCap");
  assert.equal(host.slots.filter((slot) => slot.player).length, before);
  assert.equal(host.bench.length, 1);
});
