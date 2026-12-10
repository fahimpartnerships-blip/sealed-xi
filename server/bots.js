import { FORMATIONS } from "../shared/formations.js";
import { lineFor, playerFitsRole } from "../shared/positions.js";
import {
  MAX_CURRENT_IN_XI,
  MIN_BID,
  addBot,
  currentLot,
  currentsInXI,
  lockFormation,
  placePlayer,
  publicLot,
  submitBid,
} from "./engine.js";

/**
 * Computer bidders for demo tables. A bot only uses what a person at the table could know:
 * the public card (name, club, positions, or the clue for a mystery player), its own budget
 * and open spots. It never reads the hidden EA FC rating. Its sense of how big a name is comes
 * from the pool's star / good / semi-decent banding, the same way a fan knows Haaland is a star.
 */

export const BOT_NAMES = ["Fergie Bot", "Wenger Bot", "Klopp Bot", "Pep Bot", "Mourinho Bot"];

function rand(rng, min, max) {
  return min + rng() * (max - min);
}

export function seatBots(state, rng = state.rng || Math.random) {
  const taken = new Set(state.players.map((player) => player.name.toLowerCase()));
  const names = BOT_NAMES.filter((name) => !taken.has(name.toLowerCase()));
  const seated = [];
  while (state.players.length < state.playerCount) {
    const name = names.shift() || `Bot ${seated.length + 1}`;
    const bot = addBot(state, { name });
    // Each bot gets its own temperament so the table doesn't bid in lockstep.
    bot.botStyle = { aggression: rand(rng, 0.85, 1.2), starLove: rand(rng, 1.5, 2.3) };
    seated.push(bot);
  }
  // Bots pick their shapes straight away so the host is always the last to lock.
  for (const bot of seated) {
    const formation = FORMATIONS[Math.floor(rng() * FORMATIONS.length)];
    lockFormation(state, bot.id, formation.id);
  }
  return seated;
}

function openSlots(player) {
  return (player.slots || []).filter((slot) => !slot.player);
}

function fitsOpenSpot(player, card, state) {
  const open = openSlots(player);
  if (!open.length) return false;
  // Past and present: a bot with four current players in its XI can only start legends and heroes.
  if (state?.mode === "past" && card.type && !String(card.type).startsWith("Legend") && currentsInXI(player) >= MAX_CURRENT_IN_XI) {
    return false;
  }
  if (card.positions && card.positions.length) {
    return open.some((slot) => playerFitsRole(card.positions, slot.role));
  }
  if (card.line) return open.some((slot) => lineFor(slot.role) === card.line);
  return true;
}

/** A sealed bid for one bot on the player currently up. */
export function chooseBid(state, bot, rng = state.rng || Math.random) {
  const lot = currentLot(state);
  const card = publicLot(lot);
  const style = bot.botStyle || { aggression: 1, starLove: 1.8 };
  const open = openSlots(bot).length;
  const minimum = state.tie ? state.tie.amount + 1 : MIN_BID;
  const budget = bot.budget;
  if (budget <= minimum) return minimum;

  const fits = fitsOpenSpot(bot, card, state);
  // Keep a few million for every other spot that still needs filling.
  const stillToFill = fits ? Math.max(0, open - 1) : open;
  const ceiling = Math.max(minimum, Math.min(budget, budget - stillToFill * 3));

  let target;
  if (!fits) {
    // Full XI or no open spot for him: the rules say bid anyway, so keep it small.
    target = Math.round(rand(rng, 1, 4));
  } else {
    const fair = budget / Math.max(1, open);
    let weight;
    if (lot.mystery) weight = rand(rng, 0.6, 1.2);
    else if (lot.tier === "Star") weight = style.starLove * rand(rng, 0.8, 1.25);
    else if (lot.tier === "Good") weight = rand(rng, 0.55, 1.05);
    else weight = rand(rng, 0.15, 0.45);
    // Ease off early so a bot doesn't blow the lot on the first few names.
    if (open >= 9) weight *= 0.85;
    // With one spot left it can go all in.
    if (open === 1) weight = Math.max(weight, rand(rng, 0.7, 1));
    target = Math.round(fair * weight * style.aggression);
  }

  if (state.tie) {
    const nudge = Math.max(1, Math.round(state.tie.amount * rand(rng, 0, 0.15)));
    target = state.tie.amount + nudge;
  }
  return Math.max(minimum, Math.min(ceiling, budget, Math.max(1, target)));
}

/** The spot a bot chooses when its new player fits more than one. */
export function chooseSlot(state, bot) {
  const placement = state.placement;
  const options = bot.slots.filter((slot) => placement.slotIds.includes(slot.slotId));
  const natural = options.find((slot) => slot.role === placement.lot.mainPosition);
  return (natural || options[0]).slotId;
}

/**
 * What the bots need to do next, or null if they're waiting on the human.
 * Returns { kind, delay, run } so the server can pace it like a person would.
 */
export function nextBotMove(state, rng = Math.random) {
  if (!state.demo) return null;
  if (state.phase === "bidding") {
    const minimum = state.tie ? state.tie.amount + 1 : MIN_BID;
    const required = state.tie
      ? state.tie.eligibleIds
      : state.players.filter((player) => player.budget >= MIN_BID).map((player) => player.id);
    const bot = state.players.find(
      (player) => player.isBot && required.includes(player.id) && state.bids[player.id] == null && player.budget >= minimum,
    );
    if (!bot) return null;
    return {
      kind: "bid",
      delay: rand(rng, 500, 1400),
      run: () => submitBid(state, bot.id, chooseBid(state, bot)),
    };
  }
  if (state.phase === "placement" && state.placement) {
    const bot = state.players.find((player) => player.id === state.placement.playerId && player.isBot);
    if (!bot) return null;
    return {
      kind: "place",
      delay: rand(rng, 900, 1600),
      run: () => placePlayer(state, bot.id, chooseSlot(state, bot)),
    };
  }
  return null;
}
