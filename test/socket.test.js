import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { io } from "socket.io-client";
import { startServer } from "../server/index.js";

function connect(port) {
  return io(`http://127.0.0.1:${port}`, { transports: ["websocket"], forceNew: true });
}

function emit(socket, event, body = {}) {
  return new Promise((resolve) => socket.emit(event, body, resolve));
}

async function waitFor(read, predicate, label) {
  const started = Date.now();
  while (!predicate(read())) {
    if (Date.now() - started > 5000) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("two phones share a table, hide bids, and rejoin with the same team", async () => {
  const historyPath = path.join(os.tmpdir(), `sealed-xi-history-${process.pid}.json`);
  fs.writeFileSync(historyPath, JSON.stringify({ games: [] }));
  const server = await startServer({ port: 0, host: "127.0.0.1", historyPath, revealMs: 40, disconnectMs: 500 });
  const ada = connect(server.port);
  const bob = connect(server.port);
  let adaState = null;
  let bobState = null;
  ada.on("state", (state) => {
    adaState = state;
  });
  bob.on("state", (state) => {
    bobState = state;
  });

  try {
    await waitFor(() => ada.connected && bob.connected, (ready) => ready, "sockets");
    const created = await emit(ada, "createGame", { name: "Ada", playerCount: 2, mode: "current" });
    assert.equal(created.ok, true);
    await waitFor(() => adaState, (state) => state?.phase === "lobby", "lobby");
    assert.equal(adaState.code, created.code);
    assert.equal(adaState.you.budget, 750);

    const missing = await emit(bob, "joinGame", { name: "Bob", code: "ZZZZZ" });
    assert.equal(missing.ok, false);

    const joined = await emit(bob, "joinGame", { name: "Bob", code: created.code });
    assert.equal(joined.ok, true);
    await waitFor(() => adaState, (state) => state?.phase === "formations", "formations");
    await waitFor(() => bobState, (state) => state?.phase === "formations", "bob formations");

    assert.equal((await emit(ada, "lockFormation", { formationId: "433" })).ok, true);
    assert.equal((await emit(bob, "lockFormation", { formationId: "442" })).ok, true);
    await waitFor(() => adaState, (state) => state?.phase === "bidding", "bidding");
    const secretName = adaState.lot.mystery ? null : adaState.lot.name;
    assert.equal(JSON.stringify(adaState).includes('"rating"'), false);

    const adaBid = await emit(ada, "submitBid", { amount: 17 });
    assert.equal(adaBid.ok, true);
    await waitFor(() => bobState, (state) => state?.players?.find((player) => player.name === "Ada")?.bidIn, "ada locked");
    assert.equal(bobState.reveal, null);
    assert.equal(bobState.yourBid, null);
    assert.equal(bobState.lot.name || bobState.lot.clue, secretName || bobState.lot.clue);

    assert.equal((await emit(bob, "submitBid", { amount: 29 })).ok, true);
    await waitFor(() => adaState, (state) => state?.phase === "reveal" || state?.phase === "placement" || state?.phase === "bidding", "moved");
    await waitFor(
      () => adaState,
      (state) => state?.reveal?.bids?.some((bid) => bid.amount === 17) && state.reveal.bids.some((bid) => bid.amount === 29),
      "reveal amounts",
    );
    const winnerId = adaState.reveal.winnerId;
    assert.ok(winnerId);
    assert.equal((await emit(ada, "nextPlayer")).ok, true);

    await waitFor(() => adaState, (state) => state.phase !== "reveal", "after reveal");
    const winner = winnerId === adaState.you.id ? ada : bob;
    const winnerState = () => (winner === ada ? adaState : bobState);
    if (winnerState().phase === "placement") {
      const slotId = winnerState().placement.slotIds[0];
      assert.equal((await emit(winner, "placePlayer", { slotId })).ok, true);
    }

    const token = joined.token;
    const before = bobState.you.budget;
    const squadNames = JSON.stringify(bobState.squad);
    bob.close();
    const again = connect(server.port);
    let resumed = null;
    again.on("state", (state) => {
      resumed = state;
    });
    await waitFor(() => again.connected, (ready) => ready, "rejoin socket");
    const resume = await emit(again, "resume", { token });
    assert.equal(resume.ok, true);
    await waitFor(() => resumed, (state) => state?.you?.name === "Bob", "restored");
    assert.equal(resumed.you.budget, before);
    assert.equal(JSON.stringify(resumed.squad), squadNames);
    assert.equal(resumed.code, created.code);
    again.close();
  } finally {
    ada.close();
    bob.close();
    await server.close();
    fs.rmSync(historyPath, { force: true });
  }
});

for (const demoMode of ["current", "past"]) test("a demo table (" + demoMode + ") seats bots that bid, place and play a solo game to full time", async () => {
  const historyPath = path.join(os.tmpdir(), `sealed-xi-demo-history-${process.pid}.json`);
  fs.writeFileSync(historyPath, JSON.stringify({ games: [] }));
  const server = await startServer({
    port: 0,
    host: "127.0.0.1",
    historyPath,
    revealMs: 20,
    disconnectMs: 60_000,
    botDelayScale: 0.01,
    botAdvanceMs: 10,
  });
  const solo = connect(server.port);
  let state = null;
  solo.on("state", (next) => {
    state = next;
  });
  try {
    await waitFor(() => solo.connected, (ready) => ready, "socket");
    const created = await emit(solo, "createGame", { name: "Fahim", playerCount: 4, mode: demoMode, demo: true });
    assert.equal(created.ok, true);
    await waitFor(() => state, (s) => s?.phase === "formations", "formations straight away");
    assert.equal(state.demo, true);
    assert.equal(state.players.length, 4);
    assert.equal(state.players.filter((p) => p.isBot).length, 3);
    assert.equal(state.players.find((p) => p.isYou).isBot, false);
    assert.ok(state.players.filter((p) => p.isBot).every((p) => p.formationLocked));
    assert.equal(state.you.budget, 750);
    assert.equal((await emit(solo, "lockFormation", { formationId: "433" })).ok, true);

    const botBids = [];
    let botPlacements = 0;
    const seenReveals = new Set();
    const started = Date.now();
    while (state.phase !== "results") {
      if (Date.now() - started > 60_000) throw new Error("demo game did not finish");
      if (state.phase === "bidding" && state.youMustBid) {
        const amount = Math.max(state.minBid, Math.min(state.you.budget, state.minBid + Math.floor(Math.random() * 20)));
        await emit(solo, "submitBid", { amount });
      } else if (state.phase === "placement" && state.placement?.yours) {
        await emit(solo, "placePlayer", { slotId: state.placement.slotIds[0] });
      } else if (state.phase === "reveal" && state.reveal) {
        const key = JSON.stringify([state.reveal.lot?.lotId, state.reveal.kind, state.reveal.tiedAmount]);
        if (!seenReveals.has(key)) {
          seenReveals.add(key);
          for (const bid of state.reveal.bids) {
            const who = state.players.find((p) => p.id === bid.playerId);
            if (who?.isBot) botBids.push(bid.amount);
          }
          if (state.reveal.placement?.type === "choice") {
            const winner = state.players.find((p) => p.id === state.reveal.winnerId);
            if (winner?.isBot) botPlacements += 1;
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(state.results.teams.length, 4);
    for (const team of state.results.teams) {
      assert.equal(team.slots.filter((slot) => slot.player).length, 11);
      if (demoMode === "past") {
        const legends = team.slots.filter((slot) => String(slot.player.type).startsWith("Legend")).length;
        assert.ok(legends >= 7, team.name + " has only " + legends + " legends or heroes");
        console.log("demo past XI legends/heroes:", team.name, legends);
      }
      assert.ok(team.budget >= 0);
    }
    assert.ok(botBids.length > 20, "bots bid on every player");
    assert.ok(botBids.every((amount) => amount >= 1));
    assert.ok(botBids.some((amount) => amount > 1), "bots don't always bid the minimum");
    console.log(`demo: ${seenReveals.size} reveals, ${botBids.length} bot bids, ${botPlacements} bot placement choices, ratings ${state.results.teams.map((t) => t.name + " " + t.rating + " (£" + t.budget + "m left)").join(", ")}`);
  } finally {
    solo.close();
    await server.close();
  }
});

test("a normal table without demo still waits for real players", async () => {
  const historyPath = path.join(os.tmpdir(), `sealed-xi-nodemo-history-${process.pid}.json`);
  fs.writeFileSync(historyPath, JSON.stringify({ games: [] }));
  const server = await startServer({ port: 0, host: "127.0.0.1", historyPath, botDelayScale: 0.01 });
  const host = connect(server.port);
  let state = null;
  host.on("state", (next) => {
    state = next;
  });
  try {
    await waitFor(() => host.connected, (ready) => ready, "socket");
    const created = await emit(host, "createGame", { name: "Fahim", playerCount: 3, mode: "past" });
    assert.equal(created.ok, true);
    await waitFor(() => state, (s) => s?.phase === "lobby", "lobby");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(state.phase, "lobby");
    assert.equal(state.demo, false);
    assert.equal(state.players.length, 1);
    assert.equal(state.players.some((p) => p.isBot), false);
  } finally {
    host.close();
    await server.close();
  }
});

