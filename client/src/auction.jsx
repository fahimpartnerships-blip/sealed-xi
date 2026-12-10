import { useEffect, useState } from "react";
import { flag } from "./flags.js";
import { Pitch } from "./pitch.jsx";

const PRESETS = [1, 5, 10, 25, 50];

function fastPace() {
  try {
    return sessionStorage.getItem("sxi-fast") === "1";
  } catch {
    return false;
  }
}

function useRevealBeat(key) {
  const [beat, setBeat] = useState("locked");
  useEffect(() => {
    const fast = fastPace();
    const locked = fast ? 10 : 420;
    const fade = fast ? 10 : 600;
    const pause = fast ? 10 : 420;
    const winner = fast ? 10 : 880;
    setBeat("locked");
    const timers = [
      setTimeout(() => setBeat("amounts"), locked),
      setTimeout(() => setBeat("winner"), locked + fade + pause),
      setTimeout(() => setBeat("done"), locked + fade + pause + winner),
    ];
    return () => timers.forEach(clearTimeout);
  }, [key]);
  return beat;
}

function positionLine(lot) {
  if (!lot) return "";
  if (lot.line && (!lot.positions || lot.positions.length === 0)) return lot.line;
  return [lot.mainPosition, ...(lot.otherPositions || [])].filter(Boolean).join("  ·  ");
}

function BlockScreen({ lot, mode, stamp, revealed }) {
  if (!lot) return null;
  const mystery = lot.mystery && !revealed;
  return (
    <div className="block-stage">
      <div className="spotlight" aria-hidden="true" />
      <article className="block-screen" data-testid="player-card">
        {stamp && <div className="sold">SOLD</div>}
        <p className="on-block">Now on the block</p>
        {mystery ? (
          <>
            <p className="block-club">Mystery</p>
            <h2 className="block-name clue-name">{lot.clue}</h2>
            <p className="block-pos">{positionLine(lot) || "Position under wraps"}</p>
          </>
        ) : (
          <>
            <p className="block-club">{lot.club}</p>
            <h2 className="block-name">{lot.name}</h2>
            <p className="block-meta">
              {flag(lot.nationality) ? `${flag(lot.nationality)} ` : ""}
              {lot.nationality}
            </p>
            {mode === "past" && lot.type && (
              <p className="block-era">{String(lot.type).startsWith("Legend") ? "Legend / Hero" : "Current player"}</p>
            )}
            {mode === "past" && lot.era && <p className="block-era">{lot.era}</p>}
            <p className="block-pos">{positionLine(lot)}</p>
            {revealed && lot.clue && <p className="block-era">{lot.clue}</p>}
          </>
        )}
      </article>
      <div className="podium" aria-hidden="true" />
    </div>
  );
}

function biddingFace(player) {
  if (player.bidIn) return { text: "LOCKED", kind: "locked" };
  if (player.mustBid) return { text: player.isYou ? "—" : "•••", kind: player.isYou ? "dash" : "wait" };
  if (player.budget < 1 && player.filled < 11) return { text: "£0", kind: "wait" };
  return { text: "OUT", kind: "wait" };
}

function Bidder({ player, revealBid, beat, compact, revealKind }) {
  const showingReveal = Boolean(revealBid) || beat;
  const showAmount = revealBid && (beat === "amounts" || beat === "winner" || beat === "done");
  const winnerMoment = beat === "winner" || beat === "done";
  const isWinner = Boolean(revealBid?.winner) && winnerMoment;
  const dim = Boolean(revealBid) && winnerMoment && !revealBid.winner && revealKind === "win";
  const youOpen = player.isYou && !showingReveal;
  const face = biddingFace(player);
  const amount = revealBid ? `£${revealBid.amount}m` : "";
  const lockedText = revealBid ? "LOCKED" : face.text;
  const lockedKind = revealBid ? "locked" : face.kind;

  return (
    <div className={`bidder-wrap${compact ? " compact" : ""}`}>
      <div
        className={[
          "bidder",
          compact ? "compact" : "",
          youOpen ? "you-open" : "",
          isWinner ? "winner" : "",
          dim ? "dim" : "",
        ].filter(Boolean).join(" ")}
        data-testid={player.isYou ? "bidder-you" : undefined}
      >
        {isWinner && <span className="winner-tag">Winner</span>}
        {isWinner && (
          <span className="sparks" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => (
              <i key={index} style={{ "--i": index }} />
            ))}
          </span>
        )}
        <div className="bidder-copy">
          <strong className="bidder-name">
            {player.isBot && <span className="bot-tag" data-testid="bot-tag">Bot</span>}
            {player.isYou ? "You" : player.name}
          </strong>
          <span className="bidder-budget">£{player.budget}m</span>
        </div>
        <div className={`bidder-display ${lockedKind}`}>
          <span className={showAmount ? "layer out" : "layer in"}>{lockedText}</span>
          <span className={showAmount ? "layer amount in" : "layer amount out"}>{amount}</span>
        </div>
      </div>
      <div className="stand" aria-hidden="true" />
    </div>
  );
}

function BidControls({ state, send }) {
  const [bid, setBid] = useState(String(state.minBid));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const start = state.tie ? state.minBid : Math.min(10, state.you.budget);
    setBid(String(Math.max(state.minBid, Math.min(start, state.you.budget))));
  }, [state.lot?.lotId, state.tie?.round, state.minBid, state.you.budget]);

  const amount = Number(bid);
  const valid = Number.isInteger(amount) && amount >= state.minBid && amount <= state.you.budget;
  let reason = `Minimum £${state.minBid}m. You have £${state.you.budget}m.`;
  if (state.tie) reason = `Beat £${state.tie.amount}m. You have £${state.you.budget}m.`;
  if (!valid && bid !== "") {
    reason = amount > state.you.budget ? `You only have £${state.you.budget}m left.` : `Bid at least £${state.minBid}m.`;
  }

  return (
    <div className="bid-box" data-testid="bid-box">
      <p className="bid-label">Your bid, in millions</p>
      <div className="bid-entry">
        <button className="step" type="button" aria-label="Decrease bid" onClick={() => setBid(String(Math.max(state.minBid, (Number(bid) || state.minBid) - 1)))}>–</button>
        <input className="bid-input" data-testid="bid-input" inputMode="numeric" value={bid} onChange={(event) => setBid(event.target.value.replace(/[^\d]/g, ""))} />
        <button className="step" type="button" aria-label="Increase bid" onClick={() => setBid(String(Math.min(state.you.budget, (Number(bid) || 0) + 1)))}>+</button>
      </div>
      <div className="presets">
        {PRESETS.map((preset) => (
          <button key={preset} type="button" className={Number(bid) === preset ? "preset on" : "preset"} disabled={preset > state.you.budget || preset < state.minBid} onClick={() => setBid(String(preset))}>
            {preset}
          </button>
        ))}
      </div>
      <p className="hint">{reason}</p>
      <button
        className="btn"
        type="button"
        data-testid="lock-bid"
        disabled={!valid || busy}
        onClick={async () => {
          if (!valid) return;
          setBusy(true);
          await send("submitBid", { amount });
          setBusy(false);
        }}
      >
        Lock £{valid ? amount : "—"}m
      </button>
    </div>
  );
}

export function Auction({ state, send }) {
  const reveal = state.phase === "reveal" ? state.reveal : null;
  const revealKey = reveal ? `${reveal.lot?.lotId || reveal.lot?.id || "lot"}-${reveal.kind}-${reveal.winningAmount ?? reveal.tiedAmount ?? "x"}` : "";
  const beat = useRevealBeat(reveal ? revealKey : "idle");
  const liveBeat = reveal ? beat : null;
  const lot = state.phase === "bidding" ? state.lot : reveal?.lot || state.placement?.lot;
  const revealed = state.phase !== "bidding";
  const compact = state.players.length >= 5;
  const bidsById = new Map((reveal?.bids || []).map((bid) => [bid.playerId, bid]));
  const winner = reveal?.bids?.find((bid) => bid.winner);
  const away = state.players.filter((player) => !player.connected);
  const filled = state.players.find((player) => player.isYou)?.filled ?? 0;

  return (
    <div className="stack auction-room" data-testid="auction">
      {away.length > 0 && (
        <p className="banner">
          <strong>{away.map((player) => player.name).join(", ")}</strong> dropped off. Their team is saved. If they’re gone a minute, the table bids the minimum for them.
        </p>
      )}
      {state.tie && state.phase === "bidding" && (
        <p className="banner" data-testid="tie-banner">
          Deadlock at £{state.tie.amount}m. {state.tie.youAreIn ? `Your new bid has to beat £${state.tie.amount}m.` : "The tied clubs are bidding again in secret."}
        </p>
      )}

      <BlockScreen
        lot={lot}
        mode={state.mode}
        revealed={revealed}
        stamp={Boolean(reveal && reveal.kind === "win" && (liveBeat === "winner" || liveBeat === "done"))}
      />

      <p className="bidders-label">The bidders</p>
      <div className="auction-table">
        <div className={compact ? "bidders grid" : "bidders"}>
          {state.players.map((player) => (
            <Bidder
              key={player.id}
              player={player}
              compact={compact}
              beat={liveBeat}
              revealKind={reveal?.kind || ""}
              revealBid={reveal ? bidsById.get(player.id) || null : null}
            />
          ))}
        </div>
      </div>

      {state.phase === "bidding" && state.youMustBid && <BidControls state={state} send={send} />}
      {state.phase === "bidding" && !state.youMustBid && state.yourBid != null && (
        <p className="hint" data-testid="sealed">Your bid is locked. Amounts stay hidden until everyone is in.</p>
      )}
      {state.phase === "bidding" && !state.youMustBid && state.yourBid == null && (
        <p className="banner">
          {state.you.budget < 1
            ? "You’re out of funds. You’ll only get this player if a paid bid can’t take him without leaving an XI short."
            : "You’re sitting this bid out."}
        </p>
      )}

      {reveal && liveBeat === "done" && (
        <div className="result-line" data-testid="reveal">
          {reveal.kind === "win" && winner && (
            <p className="result-copy">{winner.name} wins {reveal.lot.name} for £{reveal.winningAmount}m</p>
          )}
          {reveal.kind === "tie" && <p className="result-copy">{reveal.note}</p>}
          {reveal.kind === "discard" && <p className="result-copy" data-testid="discard-note">{reveal.note}</p>}
          {reveal.kind === "win" && reveal.placement?.type === "bench" && reveal.placement.reason === "currentCap" && (
            <p className="hint">{winner?.name} already has four current players in the XI, so he goes on the bench.</p>
          )}
          {reveal.kind === "win" && reveal.placement?.type === "bench" && reveal.placement.reason !== "currentCap" && <p className="hint">No open spot. He’s on the bench.</p>}
          {reveal.kind === "win" && reveal.placement?.type === "auto" && <p className="hint">Straight into the {reveal.placement.role}.</p>}
          {reveal.kind === "win" && reveal.placement?.type === "choice" && <p className="hint">He fits more than one spot. The winner chooses.</p>}
          {reveal.note && reveal.kind === "win" && <p className="note">{reveal.note}</p>}
          <button className="btn next-in" type="button" data-testid="next-player" onClick={() => send("nextPlayer")}>
            {reveal.kind === "tie" ? "Continue" : "Next player"}
          </button>
        </div>
      )}

      {state.phase === "placement" && state.placement?.yours && (
        <div data-testid="placement">
          <p className="banner"><strong>Choose his spot.</strong> The glowing positions are the ones he can start.</p>
          <Pitch
            slots={state.squad.slots}
            highlightIds={state.placement.slotIds}
            onSlot={(slot) => send("placePlayer", { slotId: slot.slotId })}
            showPaid
            label="Choose a position"
          />
        </div>
      )}
      {state.phase === "placement" && state.placement && !state.placement.yours && (
        <p className="banner">Waiting for {state.placement.name} to choose a position.</p>
      )}
      {state.currentCap != null && state.phase === "bidding" && state.youMustBid && state.you.currentsInXI >= state.currentCap && filled < 11 && (
        <p className="fine" data-testid="cap-hint">
          You already have {state.currentCap} current players in your XI. If he’s a current player and you win him, he goes on the bench. Your other spots are for legends and heroes.
        </p>
      )}
      {filled === 11 && state.phase === "bidding" && state.youMustBid && (
        <p className="fine">Your XI is full. If you win him, he goes on the bench.</p>
      )}
    </div>
  );
}
