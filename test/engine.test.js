import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { playerFitsRole } from "../shared/positions.js";
import {
  STARTING_BUDGET,
  budgetFor,
  addPlayer,
  advance,
  applyDisconnectTimeouts,
  createGame,
  currentLot,
  lockFormation,
  mysteryDisclosure,
  placePlayer,
  recencyWeight,
  setConnected,
  submitBid,
  viewFor,
  weightedPick,
} from "../server/engine.js";
import { loadPools } from "../server/pools.js";

const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");

function player(id, role, extras = {}) {
  const positions = [role, ...(extras.otherPositions || [])];
  return {
    id,
    name: extras.name || `Player ${id}`,
    type: "Current",
    club: extras.club || "Test FC",
    era: "Now",
    nationality: "England",
    mainPosition: role,
    otherPositions: extras.otherPositions || [],
    positions,
    rating: extras.rating ?? 80,
    tier: extras.tier || (extras.rating >= 85 ? "Star" : "Good"),
    ratingStatus: "Verified",
    sourceUrl: "https://example.test/secret-rating-file",
    pool: "Current",
    clue: extras.clue ?? null,
  };
}

function squadPool() {
  const needs = { GK: 3, LB: 3, CB: 6, RB: 3, LM: 3, CM: 6, RM: 3, ST: 6, CAM: 2 };
  const pool = [];
  for (const [role, count] of Object.entries(needs)) {
    for (let i = 0; i < count; i++) {
      pool.push(player(`${role}-${i}`, role, { rating: 70 + ((i + role.length) % 20), name: `${role} Person ${i}` }));
    }
  }
  return pool;
}

function secretKeys(value, found = []) {
  if (!value || typeof value !== "object") return found;
  for (const [key, child] of Object.entries(value)) {
    if (key === "rating" || key === "tier" || key === "sourceUrl") found.push(key);
    secretKeys(child, found);
  }
  return found;
}

function startTable(pool, names = ["Ada", "Bob"], formation = "442") {
  const { state, host } = createGame({
    code: "TABLE",
    mode: "current",
    playerCount: names.length,
    hostName: names[0],
    pool,
    rng: () => 0.2,
  });
  const people = [host];
  for (const name of names.slice(1)) people.push(addPlayer(state, { name }));
  for (const person of people) lockFormation(state, person.id, formation);
  return { state, people };
}

function bidBoth(state, people, amounts) {
  people.forEach((person, index) => {
    if (state.phase !== "bidding") return;
    const view = viewFor(state, person.id);
    if (!view.youMustBid) return;
    submitBid(state, person.id, amounts[index]);
  });
}

test("recency makes recent players less likely to be drawn", () => {
  const items = [{ id: "often" }, { id: "fresh" }];
  const counts = { often: 5, fresh: 0 };
  assert.ok(recencyWeight("often", counts) < recencyWeight("fresh", counts));
  let freshFirst = 0;
  const trials = 400;
  for (let i = 0; i < trials; i++) {
    const [first] = weightedPick(items, 1, (item) => recencyWeight(item.id, counts), Math.random);
    if (first.id === "fresh") freshFirst += 1;
  }
  assert.ok(freshFirst > 300, `fresh was first ${freshFirst}/${trials}`);
});

test("mystery disclosure hides a unique position combination", () => {
  const pool = [];
  for (let i = 0; i < 12; i++) pool.push(player(`lw-${i}`, "LW"));
  const unique = player("raph", "LW", { otherPositions: ["RW", "CAM", "LM"], name: "Raphinha" });
  pool.push(unique);
  assert.equal(mysteryDisclosure(unique, pool).positionReveal, "main");
  const rare = player("only-gk", "GK");
  assert.equal(mysteryDisclosure(rare, [rare]).positionReveal, "line");
  const common = player("st-copy", "ST", { otherPositions: ["LW"] });
  const commons = Array.from({ length: 4 }, (_, i) => player(`c-${i}`, "ST", { otherPositions: ["LW"] }));
  assert.equal(mysteryDisclosure(common, [...commons, common]).positionReveal, "all");
});

test("highest bid wins, ties rebid, and a short budget is resolved", () => {
  const { state, people } = startTable(squadPool());
  const [ada, bob] = people;
  const lot = currentLot(state);
  assert.ok(lot);
  assert.equal(secretKeys(viewFor(state, ada.id)).length, 0);

  submitBid(state, ada.id, 12);
  const mid = viewFor(state, bob.id);
  assert.equal(mid.players.find((player) => player.id === ada.id).bidIn, true);
  assert.equal(mid.reveal, null);
  assert.equal(mid.yourBid, null);
  submitBid(state, bob.id, 12);
  assert.equal(state.phase, "reveal");
  assert.equal(state.reveal.kind, "tie");
  assert.equal(secretKeys(viewFor(state, ada.id)).length, 0);
  advance(state);
  assert.equal(state.phase, "bidding");
  assert.equal(state.tie.amount, 12);
  assert.throws(() => submitBid(state, bob.id, 12), /more than/);
  submitBid(state, ada.id, 13);
  submitBid(state, bob.id, 18);
  assert.equal(state.reveal.winnerId, bob.id);
  assert.equal(state.reveal.winningAmount, 18);
  assert.equal(bob.budget, STARTING_BUDGET - 18);
});

test("a tied player who cannot raise loses at the original price, and a dead budget is drawn", () => {
  const pool = squadPool();
  const { state, people } = startTable(pool);
  const [ada, bob] = people;
  ada.budget = 15;
  bob.budget = 9;
  bidBoth(state, people, [9, 9]);
  assert.equal(state.reveal.kind, "win");
  assert.equal(state.reveal.winnerId, ada.id);
  assert.equal(state.reveal.winningAmount, 9);
  assert.match(state.reveal.note, /can't bid above £9m/);

  const second = startTable(squadPool(), ["Cyd", "Dee"]);
  second.people[0].budget = 7;
  second.people[1].budget = 7;
  second.state.rng = () => 0;
  bidBoth(second.state, second.people, [7, 7]);
  assert.equal(second.state.reveal.kind, "win");
  assert.equal(second.state.reveal.winningAmount, 7);
  assert.match(second.state.reveal.note, /drawn/);
  assert.equal(second.state.reveal.winnerId, second.people[0].id);
});

test("bench, forced finish, mystery mask, and a placement choice", () => {
  const pool = squadPool();
  pool.push(player("cam-odd", "CAM", { name: "Mystery Camille", clue: "Grew up beside a quiet dock.", rating: 90, tier: "Star" }));
  const { state, people } = startTable(pool);
  const [ada, bob] = people;

  for (const person of people) {
    for (const slot of person.slots) {
      if (person === ada && slot.role === "ST") continue;
      slot.player = {
        id: `filled-${slot.slotId}`,
        name: "Already There",
        club: "Test FC",
        nationality: "England",
        era: "Now",
        type: "Current",
        mainPosition: slot.role,
        otherPositions: [],
        positions: [slot.role],
        rating: 77,
        paid: 1,
      };
    }
  }
  assert.equal(ada.slots.filter((slot) => !slot.player).length, 2);

  const cam = pool.find((entry) => entry.id === "cam-odd");
  state.queue = [{
    lotId: "lot-mystery",
    id: cam.id,
    name: cam.name,
    club: cam.club,
    nationality: cam.nationality,
    era: cam.era,
    type: cam.type,
    mainPosition: cam.mainPosition,
    otherPositions: [],
    positions: cam.positions,
    rating: cam.rating,
    tier: cam.tier,
    clue: cam.clue,
    mystery: true,
    positionReveal: "line",
    line: "Attack",
  }];
  state.lotIndex = 0;
  state.phase = "bidding";
  state.bids = {};
  state.bidAuto = {};
  state.tie = null;
  state.usedIds.add(cam.id);

  const masked = JSON.stringify(viewFor(state, bob.id));
  assert.equal(masked.includes("Mystery Camille"), false);
  assert.equal(masked.includes("quiet dock"), true);
  assert.equal(secretKeys(viewFor(state, bob.id)).length, 0);

  submitBid(state, ada.id, 6);
  submitBid(state, bob.id, 4);
  assert.equal(state.reveal.winnerId, ada.id);
  assert.equal(state.reveal.placement.type, "bench");
  assert.equal(ada.bench.length, 1);
  assert.equal(ada.bench[0].rating, 90);
  assert.equal(JSON.stringify(viewFor(state, bob.id)).includes("Mystery Camille"), true);
  assert.equal(secretKeys(viewFor(state, bob.id)).length, 0);
  assert.equal(JSON.stringify(viewFor(state, bob.id)).includes(ada.bench[0].name) , true);

  advance(state);
  for (const slot of ada.slots.filter((slot) => slot.role === "ST")) slot.player = null;
  const striker = pool.find((entry) => entry.mainPosition === "ST" && !state.usedIds.has(entry.id));
  state.queue.push({
    lotId: "lot-st",
    id: striker.id,
    name: striker.name,
    club: striker.club,
    nationality: striker.nationality,
    era: striker.era,
    type: striker.type,
    mainPosition: "ST",
    otherPositions: [],
    positions: ["ST"],
    rating: striker.rating,
    tier: striker.tier,
    clue: null,
    mystery: false,
    positionReveal: "all",
    line: null,
  });
  state.lotIndex = state.queue.length - 1;
  state.phase = "bidding";
  state.bids = {};
  state.tie = null;
  state.reveal = null;
  state.placement = null;
  submitBid(state, ada.id, 11);
  submitBid(state, bob.id, 3);
  assert.equal(state.reveal.placement.type, "choice");
  advance(state);
  assert.equal(state.phase, "placement");
  assert.equal(viewFor(state, bob.id).placement.yours, false);
  assert.equal(viewFor(state, bob.id).placement.slotIds.length, 0);
  const choice = viewFor(state, ada.id);
  assert.equal(choice.placement.slotIds.length, 2);
  assert.equal(secretKeys(choice).length, 0);
  placePlayer(state, ada.id, choice.placement.slotIds[0]);
  assert.equal(ada.slots.filter((slot) => slot.role === "ST" && slot.player).length, 1);
  assert.equal(ada.slots.filter((slot) => !slot.player).length, 1);
});

test("the last needed player cannot be benched by a higher bid", () => {
  const { state, people } = startTable(squadPool());
  const [ada, bob] = people;
  for (const person of people) {
    for (const slot of person.slots) {
      if (person === bob && slot.role === "GK" && !bob.slots.some((entry) => entry.role === "GK" && entry.player)) {
        continue;
      }
      const card = state.pool.find((entry) => !state.usedIds.has(entry.id) && entry.mainPosition === slot.role);
      assert.ok(card, slot.role);
      state.usedIds.add(card.id);
      slot.player = { ...card, paid: 1, wasMystery: false };
    }
  }
  const gk = state.pool.find((entry) => entry.mainPosition === "GK" && !state.usedIds.has(entry.id));
  assert.ok(gk);
  for (const extra of state.pool.filter((entry) => entry.mainPosition === "GK" && entry.id !== gk.id)) {
    state.usedIds.add(extra.id);
  }
  state.queue = [{
    lotId: "lot-gk",
    id: gk.id,
    name: gk.name,
    club: gk.club,
    nationality: gk.nationality,
    era: gk.era,
    type: gk.type,
    mainPosition: "GK",
    otherPositions: [],
    positions: ["GK"],
    rating: gk.rating,
    tier: gk.tier,
    clue: null,
    mystery: false,
    positionReveal: "all",
    line: null,
  }];
  state.lotIndex = 0;
  state.phase = "bidding";
  state.bids = {};
  state.bidAuto = {};
  state.tie = null;
  state.reveal = null;
  state.placement = null;
  ada.budget = 80;
  bob.budget = 20;
  submitBid(state, ada.id, 40);
  submitBid(state, bob.id, 8);
  assert.equal(state.reveal.winnerId, bob.id);
  assert.equal(state.reveal.winningAmount, 8);
  assert.equal(state.reveal.protectedWin, true);
  assert.equal(state.reveal.placement.type, "auto");
  assert.equal(bob.budget, 12);
  assert.ok(bob.slots.find((slot) => slot.role === "GK").player);
});

test("a disconnected player is bid for at the minimum so the table can move", () => {
  const { state, people } = startTable(squadPool());
  const [ada, bob] = people;
  setConnected(state, bob.id, false, 1_000);
  state.disconnectMs = 1_000;
  submitBid(state, ada.id, 5);
  assert.equal(state.phase, "bidding");
  assert.equal(applyDisconnectTimeouts(state, 1_500), false);
  assert.equal(applyDisconnectTimeouts(state, 2_500), true);
  assert.equal(state.phase, "reveal");
  const auto = state.reveal.bids.find((bid) => bid.playerId === bob.id);
  assert.equal(auto.amount, 1);
  assert.equal(auto.auto, true);
  assert.ok(state.reveal.winnerId);
});

test("bids cannot pass, undercut, or exceed budget", () => {
  const { state, people } = startTable(squadPool());
  assert.throws(() => submitBid(state, people[0].id, 0), /Minimum/);
  assert.throws(() => submitBid(state, people[0].id, people[0].budget + 1), /left/);
  submitBid(state, people[0].id, 4);
  assert.throws(() => submitBid(state, people[0].id, 5), /locked/);
});

test("full games finish for 2, 3 and 4 players in both modes", () => {
  const pools = loadPools(dataDir);
  const cases = [
    ["current", pools.current, ["Ada", "Bob"], "433"],
    ["past", pools.past, ["Ada", "Bob", "Cyd"], "352"],
    ["current", pools.current, ["Ada", "Bob", "Cyd", "Dee"], "541"],
    ["past", pools.past, ["Ada", "Bob", "Cyd", "Dee", "Eve"], "4231"],
    ["current", pools.current, ["Ada", "Bob", "Cyd", "Dee", "Eve", "Fay"], "352"],
    ["past", pools.past, ["Ada", "Bob", "Cyd", "Dee", "Eve", "Fay"], "442"],
  ];

  for (const [mode, pool, names, formation] of cases) {
    const started = Date.now();
    const { state, host } = createGame({
      code: "LIVE1",
      mode,
      playerCount: names.length,
      hostName: names[0],
      pool,
      historyCounts: {},
      rng: Math.random,
    });
    const people = [host];
    for (const name of names.slice(1)) people.push(addPlayer(state, { name }));
    assert.equal(state.phase, "formations");
    for (const person of people) lockFormation(state, person.id, formation);
    assert.equal(state.phase, "bidding");
    assert.ok(state.offeredStars >= names.length * 6 && state.offeredStars <= names.length * 9);
    assert.ok(state.mysteryCount <= 3);

    let steps = 0;
    while (state.phase !== "results") {
      if (++steps > 2500) throw new Error(`${mode} ${names.length} stuck in ${state.phase}`);
      if (state.phase === "reveal") {
        assert.equal(secretKeys(viewFor(state, people[0].id)).length, 0);
        advance(state);
        continue;
      }
      if (state.phase === "placement") {
        assert.equal(secretKeys(viewFor(state, people[0].id)).length, 0);
        placePlayer(state, state.placement.playerId, state.placement.slotIds[0]);
        continue;
      }
      if (state.phase !== "bidding") throw new Error(`unexpected ${state.phase}`);
      const lot = currentLot(state);
      const snapshot = state.phase + state.lotIndex + (state.tie?.round || 0) + Object.keys(state.bids).length;
      for (const [index, person] of people.entries()) {
        if (state.phase !== "bidding") break;
        const view = viewFor(state, person.id);
        assert.equal(secretKeys(view).length, 0);
        if (lot?.mystery && view.lot) {
          assert.equal(JSON.stringify(view).includes(`"${lot.name}"`), false);
          assert.equal(view.lot.mystery, true);
          assert.ok(view.lot.clue);
        }
        if (!view.youMustBid) continue;
        const open = person.slots.filter((slot) => !slot.player);
        const fits = open.some((slot) => playerFitsRole(lot.positions, slot.role));
        const minimum = state.tie ? state.tie.amount + 1 : 1;
        let amount = minimum;
        if (state.tie) amount = Math.min(person.budget, minimum + index);
        else if (fits) {
          const keep = Math.max(0, open.length - 1);
          const spare = person.budget - keep;
          amount = Math.max(minimum, Math.min(person.budget, spare, minimum + 3 + index));
        }
        submitBid(state, person.id, amount);
      }
      const after = state.phase + state.lotIndex + (state.tie?.round || 0) + Object.keys(state.bids).length;
      if (snapshot === after) throw new Error(`no progress in ${mode}`);
    }

    for (const person of people) {
      assert.equal(person.slots.filter((slot) => slot.player).length, 11);
      assert.equal(person.budget + person.spent, budgetFor(names.length));
      const ratings = person.slots.map((slot) => slot.player.rating);
      const average = ratings.reduce((sum, rating) => sum + rating, 0) / 11;
      const view = viewFor(state, person.id);
      const team = view.results.teams.find((entry) => entry.playerId === person.id);
      assert.equal(team.rating, Math.round(average));
      assert.equal(team.slots.length, 11);
      if (person.bench.length) {
        assert.ok(team.bench.length === person.bench.length);
        assert.ok(!team.slots.some((slot) => person.bench.some((benched) => benched.id === slot.player.id)));
      }
      const other = people.find((entry) => entry.id !== person.id);
      const during = viewFor(state, person.id);
      assert.ok(during.results.teams.some((entry) => entry.playerId === other.id));
    }
    const best = Math.max(...state.result.teams.map((team) => team.rating));
    assert.deepEqual(state.result.winnerIds, state.result.teams.filter((team) => team.rating === best).map((team) => team.playerId));
    console.log(`${mode} ${names.length} finished in ${steps} steps / ${Date.now() - started}ms, stars ${state.offeredStars}, mystery ${state.mysteryCount}`);
  }
});
