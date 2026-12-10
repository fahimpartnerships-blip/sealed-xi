import crypto from "node:crypto";
import { formationById } from "../shared/formations.js";
import { lineFor, playerFitsRole } from "../shared/positions.js";
import { canMatchAll, isLegendPlayer } from "./matching.js";

export const MAX_CURRENT_IN_XI = 4;
export const isLegend = isLegendPlayer;

export const STARTING_BUDGET = 750;
export const MIN_BID = 1;

export function budgetFor(playerCount) {
  return playerCount >= 5 ? 900 : 750;
}

/** Whole stars per person. Real pools support 6–9; a short pool uses every star it has. */
export function starsPerTable(playerCount, starPoolSize, rng, minPer = 6) {
  const maxPer = Math.min(9, Math.floor(starPoolSize / playerCount));
  if (maxPer < 6) return null;
  const low = Math.min(Math.max(6, minPer), maxPer);
  return low + Math.floor(rng() * (maxPer - low + 1));
}
export const HISTORY_WINDOW = 6;

export class GameError extends Error {
  constructor(message) {
    super(message);
    this.name = "GameError";
  }
}

export function recencyWeight(id, counts) {
  const seen = counts?.[id] || 0;
  return 1 / (1 + seen * 3);
}

export function weightedPick(items, count, weightOf, rng) {
  const pool = items.slice();
  const picked = [];
  while (picked.length < count && pool.length) {
    let total = 0;
    const weights = pool.map((item) => {
      const weight = Math.max(0.0001, weightOf(item));
      total += weight;
      return weight;
    });
    let cursor = rng() * total;
    let index = 0;
    for (; index < pool.length; index++) {
      cursor -= weights[index];
      if (cursor <= 0) break;
    }
    if (index >= pool.length) index = pool.length - 1;
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked;
}

function shuffle(list, rng) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function newId() {
  return crypto.randomBytes(8).toString("hex");
}

function newToken() {
  return crypto.randomBytes(18).toString("hex");
}

export function cleanName(name) {
  if (typeof name !== "string") throw new GameError("Enter your name.");
  const cleaned = name.replace(/\s+/g, " ").trim();
  if (cleaned.length < 1 || cleaned.length > 16) {
    throw new GameError("Use a name up to 16 characters.");
  }
  if (!/^[\p{L}\p{N}'''’. -]+$/u.test(cleaned)) {
    throw new GameError("Use letters and numbers in your name.");
  }
  return cleaned;
}

function getPlayer(state, playerId) {
  const player = state.players.find((entry) => entry.id === playerId);
  if (!player) throw new GameError("You are not at this table.");
  return player;
}

/** Past and present only: no one may start more than four current players. */
function capsActive(state) {
  return state.mode === "past";
}

export function currentsInXI(player) {
  return (player.slots || []).filter((slot) => slot.player && !isLegend(slot.player)).length;
}

/** How many more current players each owner may still start. null when the rule is off. */
function capsOf(state, bump = null) {
  if (!capsActive(state)) return null;
  const caps = new Map();
  for (const player of state.players) {
    let allowance = Math.max(0, MAX_CURRENT_IN_XI - currentsInXI(player));
    if (bump && bump.playerId === player.id) allowance = Math.max(0, allowance - 1);
    caps.set(player.id, allowance);
  }
  return caps;
}

function canFinish(state, open, supply, caps = capsOf(state)) {
  return canMatchAll(open, supply, caps ? { caps } : {});
}

function openSlotsOf(player) {
  return (player.slots || []).filter((slot) => !slot.player);
}

function everyoneFull(state) {
  return state.players.every(
    (player) => player.slots && player.slots.length === 11 && player.slots.every((slot) => slot.player),
  );
}

function openSlotList(state) {
  const slots = [];
  for (const player of state.players) {
    for (const slot of player.slots || []) {
      if (!slot.player) slots.push({ key: slot.slotId, role: slot.role, playerId: player.id });
    }
  }
  return slots;
}

function remainingSupply(state, exceptId) {
  return state.pool.filter((player) => !state.usedIds.has(player.id) && player.id !== exceptId);
}

function signature(player) {
  return [player.mainPosition, ...(player.otherPositions || [])].join("|");
}

export function mysteryDisclosure(player, pool) {
  const sig = signature(player);
  let same = 0;
  let sameMain = 0;
  for (const other of pool) {
    if (signature(other) === sig) same += 1;
    if (other.mainPosition === player.mainPosition) sameMain += 1;
  }
  if (same >= 4) return { positionReveal: "all" };
  if (sameMain >= 10) return { positionReveal: "main" };
  return { positionReveal: "line", line: lineFor(player.mainPosition) };
}

function mixByPosition(players, rng) {
  const groups = new Map();
  for (const player of players) {
    const key = player.mainPosition;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(player);
  }
  for (const group of groups.values()) {
    const shuffled = shuffle(group, rng);
    group.length = 0;
    group.push(...shuffled);
  }
  const keys = shuffle([...groups.keys()], rng);
  const mixed = [];
  let left = players.length;
  while (left > 0) {
    for (const key of keys) {
      const group = groups.get(key);
      if (group.length) {
        mixed.push(group.pop());
        left -= 1;
      }
    }
  }
  return mixed;
}

function toLot(state, player, mystery) {
  const disclosure = mystery ? mysteryDisclosure(player, state.pool) : { positionReveal: "all" };
  state.seq += 1;
  return {
    lotId: `lot-${state.seq}`,
    id: player.id,
    name: player.name,
    club: player.club,
    nationality: player.nationality,
    era: player.era,
    type: player.type,
    mainPosition: player.mainPosition,
    otherPositions: player.otherPositions || [],
    positions: player.positions,
    rating: player.rating,
    tier: player.tier,
    clue: mystery ? player.clue : null,
    mystery: Boolean(mystery),
    positionReveal: disclosure.positionReveal,
    line: disclosure.line || null,
  };
}

function buildDeck(state) {
  const tableSize = state.players.length;
  const stars = state.pool.filter((player) => player.tier === "Star");
  const past = capsActive(state);
  const perPlayer = starsPerTable(tableSize, stars.length, state.rng, past ? 8 : 6);
  const starTarget = perPlayer == null ? stars.length : tableSize * perPlayer;
  const rest = state.pool.filter((player) => player.tier !== "Star");
  const openRoles = openSlotList(state);
  const picked = [];
  const have = new Set();

  const take = (list, count) => {
    const available = list.filter((player) => !have.has(player.id));
    const got = weightedPick(
      available,
      count,
      (player) => recencyWeight(player.id, state.historyCounts),
      state.rng,
    );
    for (const player of got) {
      picked.push(player);
      have.add(player.id);
    }
    return got.length;
  };

  const usefulStars = stars.filter((player) =>
    openRoles.some((slot) => playerFitsRole(player.positions, slot.role)),
  );
  let starsGot = 0;
  if (past) {
    // Past and present: stars are mostly legends and heroes, with about one current star per person.
    const legendStars = stars.filter(isLegend);
    const currentStars = stars.filter((player) => !isLegend(player));
    const currentTarget = Math.min(currentStars.length, tableSize);
    const legendTarget = starTarget - currentTarget;
    const fitsOpen = (player) => openRoles.some((slot) => playerFitsRole(player.positions, slot.role));
    starsGot += take(legendStars.filter(fitsOpen), legendTarget);
    if (starsGot < legendTarget) starsGot += take(legendStars, legendTarget - starsGot);
    starsGot += take(currentStars.filter(fitsOpen), currentTarget);
    if (starsGot < starTarget) starsGot += take(stars, starTarget - starsGot);
  } else {
    starsGot = take(usefulStars, starTarget);
    if (starsGot < starTarget) starsGot += take(stars, starTarget - starsGot);
  }
  if (starsGot !== starTarget) {
    throw new GameError("Couldn't draw enough star players for this table.");
  }

  const roles = [...new Set(openRoles.map((slot) => slot.role))];
  for (const role of roles) {
    const demand = openRoles.filter((slot) => slot.role === role).length;
    const already = picked.filter((player) => playerFitsRole(player.positions, role)).length;
    if (demand > already) {
      take(
        rest.filter((player) => playerFitsRole(player.positions, role)),
        demand - already,
      );
    }
  }

  const target = Math.max(picked.length, tableSize * 11);
  const good = rest.filter((player) => player.tier === "Good");
  const semi = rest.filter((player) => player.tier === "Semi-decent");
  while (picked.length < target) {
    const primary = state.rng() < 0.6 ? good : semi;
    const before = picked.length;
    take(primary, 1);
    if (picked.length === before) {
      take(primary === good ? semi : good, 1);
      if (picked.length === before) break;
    }
  }

  const withClues = picked.filter((player) => player.clue);
  const mysteries = weightedPick(withClues, Math.min(3, withClues.length), () => 1, state.rng);
  const mysteryIds = new Set(mysteries.map((player) => player.id));

  state.offeredStars = picked.filter((player) => player.tier === "Star").length;
  state.starTarget = starTarget;
  state.starCap = tableSize * 9;
  if (state.offeredStars !== starTarget) {
    throw new GameError("The star draw missed its target.");
  }
  state.mysteryCount = mysteryIds.size;
  state.queue = mixByPosition(picked, state.rng).map((player) => toLot(state, player, mysteryIds.has(player.id)));
  state.lotIndex = 0;

  if (!canFinish(state, openRoles, state.pool)) {
    throw new GameError("These shapes can't be filled from this pool. Pick different formations.");
  }
}

function injectOne(state) {
  const queued = new Set(state.queue.map((lot) => lot.id));
  const openRoles = openSlotList(state);
  const candidates = state.pool.filter(
    (player) =>
      !state.usedIds.has(player.id) &&
      !queued.has(player.id) &&
      openRoles.some((slot) => playerFitsRole(player.positions, slot.role)),
  );
  if (!candidates.length) return null;
  if (capsActive(state)) {
    // Past and present: when anyone still has to find legends or heroes, deal those first.
    const caps = capsOf(state);
    const needy = new Set(
      state.players
        .filter((player) => openSlotsOf(player).length > (caps.get(player.id) ?? 0))
        .map((player) => player.id),
    );
    const wanted = candidates.filter(
      (player) =>
        isLegend(player) &&
        openRoles.some((slot) => needy.has(slot.playerId) && playerFitsRole(player.positions, slot.role)),
    );
    if (wanted.length) {
      const [pickedLegend] = weightedPick(wanted, 1, (player) => recencyWeight(player.id, state.historyCounts), state.rng);
      state.queue.push(toLot(state, pickedLegend, false));
      return pickedLegend;
    }
  }
  const starsAlready = state.queue.filter((lot) => lot.tier === "Star").length;
  const nonStars = candidates.filter((player) => player.tier !== "Star");
  const allowed = nonStars.length
    ? nonStars
    : starsAlready >= (state.starCap || state.players.length * 9)
      ? []
      : candidates;
  if (!allowed.length) return null;
  const [picked] = weightedPick(
    allowed,
    1,
    (player) => recencyWeight(player.id, state.historyCounts),
    state.rng,
  );
  state.queue.push(toLot(state, picked, false));
  return picked;
}

export function currentLot(state) {
  if (state.phase === "lobby" || state.phase === "formations" || state.phase === "results") return null;
  return state.queue[state.lotIndex] || null;
}

function requiredBidderIds(state) {
  if (state.tie) return state.tie.eligibleIds.slice();
  return state.players.filter((player) => player.budget >= MIN_BID).map((player) => player.id);
}

function occupantFrom(lot, paid) {
  return {
    id: lot.id,
    name: lot.name,
    club: lot.club,
    nationality: lot.nationality,
    era: lot.era,
    type: lot.type,
    mainPosition: lot.mainPosition,
    otherPositions: [...(lot.otherPositions || [])],
    positions: [...lot.positions],
    rating: lot.rating,
    paid,
    wasMystery: Boolean(lot.mystery),
  };
}

function identityOf(lot) {
  const wasMystery = Boolean(lot.mystery || lot.wasMystery);
  return {
    lotId: lot.lotId || null,
    id: lot.id,
    name: lot.name,
    club: lot.club,
    nationality: lot.nationality,
    era: lot.era,
    type: lot.type,
    mainPosition: lot.mainPosition,
    otherPositions: lot.otherPositions || [],
    positions: lot.positions,
    wasMystery,
    clue: wasMystery ? lot.clue || null : null,
  };
}

export function publicLot(lot) {
  if (!lot) return null;
  if (lot.mystery) {
    const hidden = {
      lotId: lot.lotId,
      mystery: true,
      clue: lot.clue,
      positionReveal: lot.positionReveal,
    };
    if (lot.positionReveal === "all") {
      hidden.mainPosition = lot.mainPosition;
      hidden.otherPositions = lot.otherPositions;
      hidden.positions = lot.positions;
    } else if (lot.positionReveal === "main") {
      hidden.mainPosition = lot.mainPosition;
      hidden.otherPositions = [];
      hidden.positions = [lot.mainPosition];
      hidden.positionsLimited = true;
    } else {
      hidden.line = lot.line;
      hidden.positions = [];
      hidden.positionsLimited = true;
    }
    return hidden;
  }
  return {
    lotId: lot.lotId,
    mystery: false,
    name: lot.name,
    club: lot.club,
    nationality: lot.nationality,
    era: lot.era,
    type: lot.type,
    mainPosition: lot.mainPosition,
    otherPositions: lot.otherPositions,
    positions: lot.positions,
  };
}

function publicOccupant(occupant, showRating) {
  if (!occupant) return null;
  const view = {
    id: occupant.id,
    name: occupant.name,
    club: occupant.club,
    nationality: occupant.nationality,
    era: occupant.era,
    type: occupant.type,
    mainPosition: occupant.mainPosition,
    otherPositions: occupant.otherPositions,
    positions: occupant.positions,
    paid: occupant.paid,
    wasMystery: Boolean(occupant.wasMystery),
  };
  if (showRating) view.rating = occupant.rating;
  return view;
}

function publicSquad(player, showRating) {
  if (!player.slots) return null;
  return {
    formationId: player.formationId,
    slots: player.slots.map((slot) => ({
      slotId: slot.slotId,
      role: slot.role,
      x: slot.x,
      y: slot.y,
      player: publicOccupant(slot.player, showRating),
    })),
    bench: player.bench.map((occupant) => publicOccupant(occupant, showRating)),
  };
}

function fittingSlots(player, lot, state) {
  if (capsActive(state) && !isLegend(lot) && currentsInXI(player) >= MAX_CURRENT_IN_XI) return [];
  return openSlotsOf(player).filter((slot) => playerFitsRole(lot.positions, slot.role));
}

function classifyBids(state, lot, bidList) {
  const open = openSlotList(state);
  const supply = remainingSupply(state, lot.id);
  const caps = capsOf(state);
  const benchOk = canFinish(state, open, supply, caps);
  return bidList.map((bid) => {
    const fitting = fittingSlots(bid.player, lot, state);
    if (benchOk && !caps) {
      return {
        ...bid,
        safeSlots: fitting,
        canTake: true,
        wouldBench: fitting.length === 0,
      };
    }
    // Past and present: taking a spot can use up a current-player allowance, so check each spot.
    const after = caps && !isLegend(lot) ? capsOf(state, { playerId: bid.player.id }) : caps;
    const safeSlots = [];
    for (const slot of fitting) {
      const rest = open.filter((entry) => entry.key !== slot.slotId);
      if (canFinish(state, rest, supply, after)) safeSlots.push(slot);
    }
    if (benchOk && safeSlots.length === 0) {
      return { ...bid, safeSlots, canTake: true, wouldBench: true };
    }
    return {
      ...bid,
      safeSlots,
      canTake: safeSlots.length > 0,
      wouldBench: false,
    };
  });
}

function publicBids(classified, winnerId) {
  return classified
    .map((bid) => ({
      playerId: bid.player.id,
      name: bid.player.name,
      amount: bid.amount,
      outOfFunds: Boolean(bid.outOfFunds),
      auto: Boolean(bid.auto),
      eligible: bid.canTake,
      winner: bid.player.id === winnerId,
    }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}

function finish(state) {
  const teams = state.players.map((player) => {
    const ratings = player.slots.map((slot) => slot.player.rating);
    const average = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
    return {
      playerId: player.id,
      name: player.name,
      rating: Math.round(average),
      average: Math.round(average * 10) / 10,
    };
  });
  const best = Math.max(...teams.map((team) => team.rating));
  state.phase = "results";
  state.reveal = null;
  state.placement = null;
  state.tie = null;
  state.bids = {};
  state.result = {
    best,
    winnerIds: teams.filter((team) => team.rating === best).map((team) => team.playerId),
    teams,
  };
  return state;
}

function beginBidding(state) {
  if (everyoneFull(state)) return finish(state);
  state.phase = "bidding";
  state.reveal = null;
  state.placement = null;
  state.bids = {};
  state.bidAuto = {};
  if (!state.tie) state.tie = null;
  if (requiredBidderIds(state).length === 0) closeBidding(state);
  return state;
}

function openNext(state) {
  if (everyoneFull(state)) return finish(state);
  state.tie = null;
  state.lotIndex += 1;
  let guard = 0;
  while (state.lotIndex >= state.queue.length) {
    if (!injectOne(state)) {
      throw new GameError("The pool ran out of players who can finish these teams.");
    }
    guard += 1;
    if (guard > 80) throw new GameError("The auction couldn't find another fitting player.");
  }
  return beginBidding(state);
}

function award(state, lot, winnerBid, classified, extra = {}) {
  const amount = winnerBid.amount;
  const player = winnerBid.player;
  if (amount > player.budget) throw new GameError("That bid is over the remaining budget.");
  player.budget -= amount;
  player.spent = (player.spent || 0) + amount;
  state.usedIds.add(lot.id);

  const highest = classified.reduce((max, bid) => Math.max(max, bid.amount), 0);
  const protectedWin = amount < highest;
  const ignored = classified.filter((bid) => !bid.canTake && bid.amount > amount);
  let note = extra.note || "";
  if (amount === 0) {
    const free = `${player.name} is out of funds, so this is a free transfer.`;
    note = note ? `${free} ${note}` : free;
  }
  if (protectedWin) {
    const who = ignored.map((bid) => `${bid.player.name} (£${bid.amount}m)`).join(", ");
    const protection = who
      ? `${who} bid higher, but taking him that way would leave an XI short. ${player.name} wins at £${amount}m.`
      : `${player.name}'s bid keeps every team able to finish.`;
    note = note ? `${note} ${protection}` : protection;
  }

  const safeSlots = winnerBid.safeSlots;
  state.reveal = {
    kind: "win",
    lot: identityOf(lot),
    bids: publicBids(classified, player.id),
    winnerId: player.id,
    winningAmount: amount,
    note,
    protectedWin,
    tieBroken: Boolean(extra.tieBroken),
  };

  if (safeSlots.length === 1) {
    safeSlots[0].player = occupantFrom(lot, amount);
    state.reveal.placement = { type: "auto", role: safeSlots[0].role, slotId: safeSlots[0].slotId };
    state.placement = null;
  } else if (safeSlots.length > 1) {
    state.placement = {
      playerId: player.id,
      lot: occupantFrom(lot, amount),
      slotIds: safeSlots.map((slot) => slot.slotId),
    };
    state.reveal.placement = { type: "choice", slotIds: state.placement.slotIds.slice() };
  } else {
    player.bench.push(occupantFrom(lot, amount));
    const capped =
      capsActive(state) && !isLegend(lot) && currentsInXI(player) >= MAX_CURRENT_IN_XI && openSlotsOf(player).length > 0;
    state.reveal.placement = capped ? { type: "bench", reason: "currentCap" } : { type: "bench" };
    state.placement = null;
  }

  state.phase = "reveal";
  state.tie = null;
  state.bids = {};
  state.bidAuto = {};
  return state;
}

function discardLot(state, lot, top, classified) {
  const amount = top[0].amount;
  state.usedIds.add(lot.id);
  state.discarded = (state.discarded || 0) + 1;
  state.phase = "reveal";
  state.reveal = {
    kind: "discard",
    lot: identityOf(lot),
    bids: publicBids(classified, null),
    tiedAmount: amount,
    winnerId: null,
    note: `Still level at £${amount}m after the re-bid. Nobody gets him, and the auction moves on.`,
  };
  state.tie = null;
  state.placement = null;
  state.bids = {};
  state.bidAuto = {};
  return state;
}

function beginTie(state, lot, top, classified) {
  const amount = top[0].amount;
  if (state.tie) {
    // This was the one allowed re-bid and it is still level. He is discarded, unless that would leave a team unable to finish.
    const supply = remainingSupply(state, lot.id);
    if (canFinish(state, openSlotList(state), supply)) return discardLot(state, lot, top, classified);
    const winner = top[Math.floor(state.rng() * top.length)];
    const names = top.map((bid) => bid.player.name).join(" and ");
    return award(state, lot, winner, classified, {
      tieBroken: true,
      note: `${names} are still level at £${amount}m and he can't be discarded without leaving a team short, so the tie is drawn. ${winner.player.name} pays £${amount}m.`,
    });
  }
  const canRaise = [];
  const cannot = [];
  for (const bid of top) {
    if (bid.player.budget >= amount + 1) canRaise.push(bid);
    else cannot.push(bid);
  }

  if (canRaise.length === 1) {
    const stuck = cannot.map((bid) => bid.player.name).join(" and ");
    return award(state, lot, canRaise[0], classified, {
      tieBroken: true,
      note: `${stuck} can't bid above £${amount}m, so ${canRaise[0].player.name} takes him at £${amount}m.`,
    });
  }

  if (canRaise.length === 0) {
    const winner = top[Math.floor(state.rng() * top.length)];
    const names = top.map((bid) => bid.player.name).join(" and ");
    return award(state, lot, winner, classified, {
      tieBroken: true,
      note: `${names} are level at £${amount}m and nobody can go higher, so the tie is drawn. ${winner.player.name} pays £${amount}m.`,
    });
  }

  const ignored = classified.filter((bid) => !bid.canTake && bid.amount > amount);
  let note = `Tie at £${amount}m. ${canRaise.map((bid) => bid.player.name).join(" and ")} bid once more, in secret, higher than £${amount}m. If it's still level, he's discarded.`;
  if (cannot.length && canRaise.length > 1) {
    note += ` ${cannot.map((bid) => bid.player.name).join(" and ")} can't afford to go higher, so they're out of the tie.`;
  }
  if (ignored.length) {
    note += ` ${ignored.map((bid) => bid.player.name).join(" and ")} bid more, but that would leave an XI short, so those bids are set aside.`;
  }

  state.tie = {
    amount,
    eligibleIds: canRaise.map((bid) => bid.player.id),
    round: (state.tie?.round || 0) + 1,
    eliminatedIds: cannot.map((bid) => bid.player.id),
  };
  state.phase = "reveal";
  state.reveal = {
    kind: "tie",
    lot: identityOf(lot),
    bids: publicBids(classified, null),
    tiedAmount: amount,
    eligibleIds: state.tie.eligibleIds.slice(),
    eliminatedIds: state.tie.eliminatedIds.slice(),
    winnerId: null,
    note,
  };
  state.bids = {};
  state.bidAuto = {};
  return state;
}

function closeBidding(state) {
  const lot = state.queue[state.lotIndex];
  if (!lot) throw new GameError("There's no player up for auction.");
  const bidList = [];

  if (state.tie) {
    for (const id of state.tie.eligibleIds) {
      const player = getPlayer(state, id);
      bidList.push({
        player,
        amount: state.bids[id],
        auto: Boolean(state.bidAuto?.[id]),
      });
    }
  } else {
    for (const player of state.players) {
      if (player.budget >= MIN_BID) {
        bidList.push({
          player,
          amount: state.bids[player.id],
          auto: Boolean(state.bidAuto?.[player.id]),
        });
      } else if (openSlotsOf(player).length > 0) {
        bidList.push({ player, amount: 0, outOfFunds: true, auto: true });
      }
    }
  }

  const classified = classifyBids(state, lot, bidList);
  const eligible = classified.filter((bid) => bid.canTake);
  if (!eligible.length) {
    throw new GameError("Nobody can take this player without leaving a team short.");
  }
  eligible.sort((a, b) => b.amount - a.amount || a.player.name.localeCompare(b.player.name));
  const topAmount = eligible[0].amount;
  const top = eligible.filter((bid) => bid.amount === topAmount);
  if (top.length > 1) return beginTie(state, lot, top, classified);
  return award(state, lot, top[0], classified);
}

export function createGame({
  code,
  mode,
  playerCount,
  hostName,
  pool,
  historyCounts = {},
  rng = Math.random,
  disconnectMs = 60_000,
  revealMs = 5600,
  now = Date.now(),
  demo = false,
}) {
  if (mode !== "current" && mode !== "past") throw new GameError("Pick a mode.");
  if (![2, 3, 4, 5, 6].includes(playerCount)) throw new GameError("Pick 2 to 6 players.");
  if (!Array.isArray(pool) || pool.length < 22) throw new GameError("The player pool is too small.");
  const state = {
    code,
    mode,
    playerCount,
    phase: "lobby",
    players: [],
    pool,
    historyCounts,
    rng,
    disconnectMs,
    revealMs,
    queue: [],
    lotIndex: 0,
    usedIds: new Set(),
    bids: {},
    bidAuto: {},
    tie: null,
    reveal: null,
    placement: null,
    offeredStars: 0,
    starTarget: 0,
    mysteryCount: 0,
    result: null,
    seq: 0,
    demo: Boolean(demo),
  };
  const host = addPlayer(state, { name: hostName, now });
  return { state, host };
}

export function addPlayer(state, { name, now = Date.now() }) {
  const cleaned = cleanName(name);
  const sameName = state.players.find((player) => player.name.toLowerCase() === cleaned.toLowerCase());
  if (sameName) {
    if (sameName.connected) throw new GameError("That name is already at the table.");
    sameName.token = newToken();
    sameName.connected = true;
    sameName.disconnectedAt = null;
    sameName.rejoinedAt = now;
    return sameName;
  }
  if (state.phase !== "lobby") {
    throw new GameError("That game has already started. If you dropped out, rejoin with the same name.");
  }
  if (state.players.length >= state.playerCount) throw new GameError("That table is full.");
  const player = {
    id: newId(),
    token: newToken(),
    name: cleaned,
    connected: true,
    disconnectedAt: null,
    formationId: null,
    formationLocked: false,
    budget: budgetFor(state.playerCount),
    spent: 0,
    slots: null,
    bench: [],
    isBot: false,
  };
  state.players.push(player);
  if (state.players.length === state.playerCount) state.phase = "formations";
  return player;
}

/** Demo tables only: seat a computer bidder. Bots never hold a socket, so they stay connected. */
export function addBot(state, { name }) {
  if (!state.demo) throw new GameError("Bots only sit at demo tables.");
  if (state.phase !== "lobby") throw new GameError("That game has already started.");
  if (state.players.length >= state.playerCount) throw new GameError("That table is full.");
  const player = {
    id: newId(),
    token: newToken(),
    name,
    connected: true,
    disconnectedAt: null,
    formationId: null,
    formationLocked: false,
    budget: budgetFor(state.playerCount),
    spent: 0,
    slots: null,
    bench: [],
    isBot: true,
  };
  state.players.push(player);
  if (state.players.length === state.playerCount) state.phase = "formations";
  return player;
}

export function setConnected(state, playerId, connected, now = Date.now()) {
  const player = getPlayer(state, playerId);
  player.connected = connected;
  player.disconnectedAt = connected ? null : now;
}

export function lockFormation(state, playerId, formationId) {
  if (state.phase !== "formations") throw new GameError("Formations are already set.");
  const formation = formationById(formationId);
  if (!formation) throw new GameError("Unknown formation.");
  const player = getPlayer(state, playerId);
  player.formationId = formation.id;
  player.formationLocked = true;
  player.slots = formation.slots.map((slot, index) => ({
    slotId: `${player.id}-${formation.id}-${index}`,
    role: slot.role,
    x: slot.x,
    y: slot.y,
    player: null,
  }));
  player.bench = [];
  if (state.players.length === state.playerCount && state.players.every((entry) => entry.formationLocked)) {
    buildDeck(state);
    beginBidding(state);
  }
  return state;
}

export function unlockFormation(state, playerId) {
  if (state.phase !== "formations") throw new GameError("Too late to change shape.");
  const player = getPlayer(state, playerId);
  player.formationLocked = false;
  return state;
}

export function submitBid(state, playerId, amount, { auto = false } = {}) {
  if (state.phase !== "bidding") throw new GameError("Bidding is closed.");
  const player = getPlayer(state, playerId);
  const required = requiredBidderIds(state);
  if (!required.includes(playerId)) throw new GameError("You're sitting this one out.");
  if (state.bids[playerId] != null) throw new GameError("Your bid is already locked.");
  if (!Number.isInteger(amount)) throw new GameError("Bid in whole millions.");
  const minimum = state.tie ? state.tie.amount + 1 : MIN_BID;
  if (amount < minimum) {
    throw new GameError(state.tie ? `Bid more than £${state.tie.amount}m.` : "Minimum bid is £1m.");
  }
  if (amount > player.budget) throw new GameError(`You only have £${player.budget}m left.`);
  state.bids[playerId] = amount;
  if (auto) state.bidAuto[playerId] = true;
  if (required.every((id) => state.bids[id] != null)) closeBidding(state);
  return state;
}

export function advance(state) {
  if (state.phase !== "reveal") return state;
  if (state.reveal?.kind === "tie") {
    state.phase = "bidding";
    state.reveal = null;
    state.bids = {};
    state.bidAuto = {};
    return state;
  }
  if (state.placement) {
    state.phase = "placement";
    return state;
  }
  return openNext(state);
}

export function placePlayer(state, playerId, slotId) {
  if (state.phase !== "placement" || !state.placement) throw new GameError("Nothing to place.");
  if (state.placement.playerId !== playerId) throw new GameError("Waiting for the winner to choose a spot.");
  const player = getPlayer(state, playerId);
  const slot = player.slots.find((entry) => entry.slotId === slotId);
  if (!slot || slot.player || !state.placement.slotIds.includes(slotId)) {
    throw new GameError("That spot isn't open for this player.");
  }
  slot.player = state.placement.lot;
  state.placement = null;
  state.reveal = null;
  return openNext(state);
}

export function applyDisconnectTimeouts(state, now) {
  if (state.phase !== "bidding") return false;
  const required = requiredBidderIds(state);
  let changed = false;
  for (const id of required) {
    if (state.phase !== "bidding") break;
    if (state.bids[id] != null) continue;
    const player = getPlayer(state, id);
    if (player.connected || !player.disconnectedAt) continue;
    if (now - player.disconnectedAt < state.disconnectMs) continue;
    const minimum = state.tie ? state.tie.amount + 1 : MIN_BID;
    if (player.budget < minimum) continue;
    submitBid(state, id, minimum, { auto: true });
    changed = true;
  }
  return changed;
}

function resultsView(state) {
  const winnerIds = new Set(state.result.winnerIds);
  const teams = state.players
    .map((player) => {
      const summary = state.result.teams.find((team) => team.playerId === player.id);
      return {
        playerId: player.id,
        name: player.name,
        budget: player.budget,
        rating: summary.rating,
        average: summary.average,
        winner: winnerIds.has(player.id),
        formationId: player.formationId,
        slots: publicSquad(player, true).slots,
        bench: publicSquad(player, true).bench,
      };
    })
    .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  return {
    best: state.result.best,
    winnerIds: state.result.winnerIds,
    coWinners: state.result.winnerIds.length > 1,
    teams,
  };
}

export function viewFor(state, playerId) {
  const you = getPlayer(state, playerId);
  const required = state.phase === "bidding" ? requiredBidderIds(state) : [];
  const showRatings = state.phase === "results";
  const lot = state.phase === "bidding" || state.phase === "reveal" ? state.queue[state.lotIndex] : null;

  return {
    code: state.code,
    mode: state.mode,
    playerCount: state.playerCount,
    phase: state.phase,
    demo: Boolean(state.demo),
    revealMs: state.revealMs,
    you: {
      id: you.id,
      name: you.name,
      budget: you.budget,
      currentsInXI: currentsInXI(you),
    },
    currentCap: capsActive(state) ? MAX_CURRENT_IN_XI : null,
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      budget: player.budget,
      connected: player.connected,
      isBot: Boolean(player.isBot),
      isYou: player.id === you.id,
      formationLocked: player.formationLocked,
      formationId: player.formationLocked ? player.formationId : null,
      filled: player.slots ? player.slots.filter((slot) => slot.player).length : 0,
      total: 11,
      bidIn: required.includes(player.id) ? state.bids[player.id] != null : false,
      mustBid: required.includes(player.id),
      inTie: state.tie ? state.tie.eligibleIds.includes(player.id) : false,
    })),
    youMustBid: required.includes(you.id) && state.bids[you.id] == null,
    yourBid: Object.prototype.hasOwnProperty.call(state.bids, you.id) ? state.bids[you.id] : null,
    minBid: state.tie ? state.tie.amount + 1 : MIN_BID,
    lot: state.phase === "bidding" ? publicLot(lot) : null,
    auctionNumber: ["bidding", "reveal", "placement"].includes(state.phase) ? state.lotIndex + 1 : 0,
    reveal: state.reveal
      ? {
          ...state.reveal,
          lot: state.reveal.lot,
        }
      : null,
    tie: state.tie
      ? {
          amount: state.tie.amount,
          round: state.tie.round,
          eligibleIds: state.tie.eligibleIds,
          youAreIn: state.tie.eligibleIds.includes(you.id),
        }
      : null,
    placement:
      state.phase === "placement" && state.placement
        ? {
            playerId: state.placement.playerId,
            name: getPlayer(state, state.placement.playerId).name,
            yours: state.placement.playerId === you.id,
            slotIds: state.placement.playerId === you.id ? state.placement.slotIds : [],
            lot: identityOf(state.placement.lot),
          }
        : null,
    squad: publicSquad(you, showRatings),
    results: showRatings ? resultsView(state) : null,
    offeredStars: state.phase === "results" ? state.offeredStars : null,
    mysteryCount: state.phase === "results" ? state.mysteryCount : null,
  };
}

export function auctionedIds(state) {
  return [...state.usedIds];
}
