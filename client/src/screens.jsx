import { useEffect, useState } from "react";
import { FORMATIONS, formationById, formationHasWingBack } from "../../shared/formations.js";
import { flag } from "./flags.js";
import { Pitch } from "./pitch.jsx";

export const RULES = [
  ["The table", "Up to six friends, one link. The host picks 2–6 players and a mode, then reads out the password. Everyone else taps Join."],
  ["Money", "Two, three or four players start with £750m each. Five or six start with £900m each. You can spend it all. The minimum bid is £1m. You have to bid on every player while you still have at least £1m. There is no timer."],
  ["Sealed bids", "Lock your bid without seeing the others. When everyone has locked, the bids are shown together and the highest bidder pays what they offered."],
  ["Ties", "Only the tied players bid again, once, in secret, and the new bid has to be higher than the tied amount. If only one of them can afford to go higher, they win at the original price. If nobody can, the tie is drawn at random and that price stands. If the single re-bid is still level, the footballer is discarded: nobody gets him and the auction moves on to the next one."],
  ["Your XI", "Pick one of 12 shapes before the auction. A player can fill any position listed for him. If he fits one open spot, he goes there. If he fits more than one, you choose. Wing-back spots (LWB and RWB) can be filled by that side’s full-back or wide midfielder, because the pool has no wing-back tag."],
  ["The end", "The auction ends the moment every player’s starting XI is full. Benches are never filled for their own sake. Then each XI is revealed, one team at a time, and the highest rated XI wins."],
  ["Legends and heroes", "Past and present only: at least 7 of your 11 starters must be legends or heroes. Once you have four current players in your XI, any other current player you win goes on the bench so your remaining spots stay open for legends and heroes. Current players mode has no such rule."],
  ["The bench", "If you win someone who fits none of your open spots, he goes on the bench. The bench does not count toward your rating or your eleven. If parking him on the bench would make it impossible for every team to finish, that bid is set aside and the highest bid that keeps the game alive wins."],
  ["Out of funds", "If you still have empty spots and under £1m, you stay in at £0. You only get the player when a paid bid cannot take him without leaving an XI short. That one is a free transfer."],
  ["Hidden ratings", "EA FC ratings stay hidden all night. At the end, each XI is averaged and rounded. The highest rounded rating wins. A tie on that number is a shared win. The bench is left out."],
  ["Mystery players", "Up to three players a game are auctioned from a clue instead of a name. You see a position only when it would not point to one person. The name comes out when the bids do."],
  ["If someone drops", "Refresh the page, or rejoin with the password and the same name. Your team and budget stay. If they are gone for a minute mid-bid, the table locks the minimum legal bid for them so the night can finish."],
  ["The pool", "Each game draws six to nine star players for every person at the table, then good and semi-decent players so the shapes can be filled. In Past and present the draw is legend and hero heavy, roughly two thirds legends and heroes and one third current players. Players from the last few games are less likely to come up again."],
];

function positionLine(lot) {
  if (!lot) return "";
  if (lot.line && (!lot.positions || lot.positions.length === 0)) return lot.line;
  const positions = [lot.mainPosition, ...(lot.otherPositions || [])].filter(Boolean);
  return positions.join("  ·  ");
}

function kindTag(type) {
  if (!type) return null;
  return String(type).startsWith("Legend") ? "Legend" : "Current";
}

export function ScoutCard({ lot, mode, revealed, stamp }) {
  if (!lot) return null;
  if (lot.mystery && !revealed) {
    return (
      <article className="scout mystery" data-testid="player-card">
        <p className="kicker">Mystery footballer</p>
        <p className="clue">{lot.clue}</p>
        <p className="positions">{positionLine(lot) || "Position under wraps"}</p>
        {lot.positionsLimited && (
          <p className="fine">The exact position is hidden so the clue still has somewhere to hide.</p>
        )}
      </article>
    );
  }
  const tag = mode === "past" ? kindTag(lot.type) : null;
  return (
    <article className="scout" data-testid="player-card">
      {stamp && <div className="sold">SOLD</div>}
      <p className="kicker">{revealed && lot.wasMystery ? "Unmasked" : "Up for auction"}</p>
      <div className="card-top">
        {tag && <span className="tag">{tag}</span>}
        <span className="club">{lot.club}</span>
      </div>
      <h2>{lot.name}</h2>
      <p className="meta">
        {flag(lot.nationality) ? `${flag(lot.nationality)} ` : ""}
        {lot.nationality}
      </p>
      {mode === "past" && lot.era && <p className="era">{lot.era}</p>}
      <p className="positions">{positionLine(lot)}</p>
      {revealed && lot.clue && <p className="clue small">{lot.clue}</p>}
    </article>
  );
}

export function RulesSheet({ onClose }) {
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="How to play" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>How to play</h2>
          <button className="icon-btn" type="button" onClick={onClose}>Close</button>
        </header>
        <div className="rules">
          {RULES.map(([title, body]) => (
            <div className="rule" key={title}>
              <div>
                <strong>{title}</strong>
                <span>{body}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function MyTeam({ state, onClose, onPlace }) {
  const yours = state.placement?.yours;
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="My team" data-testid="my-team-sheet" onClick={(event) => event.stopPropagation()}>
        <header>
          <div>
            <p className="kicker">My team</p>
            <h2>£{state.you.budget}m left</h2>
          </div>
          <button className="icon-btn" type="button" onClick={onClose}>Close</button>
        </header>
        {state.squad ? (
          <>
            <p className="quiet" style={{ marginBottom: 8 }}>
              {formationById(state.squad.formationId)?.name} · {state.players.find((player) => player.isYou)?.filled || 0}/11
            </p>
            <Pitch
              slots={state.squad.slots}
              showPaid
              highlightIds={yours ? state.placement.slotIds : null}
              onSlot={yours ? (slot) => onPlace(slot.slotId) : null}
              label="Your eleven"
            />
            <h3 style={{ margin: "14px 0 0", fontFamily: "var(--display)" }}>Bench</h3>
            <div className="bench">
              {state.squad.bench.length === 0 && <p className="empty">Nobody on the bench. They would not count toward the rating anyway.</p>}
              {state.squad.bench.map((player) => (
                <div className="bench-row" key={player.id}>
                  <span>{player.name}<br /><em className="quiet">{player.positions.join(" · ")}</em></span>
                  <strong>£{player.paid}m</strong>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="empty">Lock a formation and your pitch will live here.</p>
        )}
      </div>
    </div>
  );
}

export function Home({ send, onPreview }) {
  const [screen, setScreen] = useState("home");
  const [name, setName] = useState("");
  const [count, setCount] = useState(4);
  const [mode, setMode] = useState("current");
  const [demo, setDemo] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  function chooseMode(next) {
    setMode(next);
    onPreview(next);
  }

  async function create(event) {
    event.preventDefault();
    setBusy(true);
    await send("createGame", { name, playerCount: count, mode, demo });
    setBusy(false);
  }

  async function join(event) {
    event.preventDefault();
    setBusy(true);
    await send("joinGame", { name, code });
    setBusy(false);
  }

  if (screen === "start") {
    return (
      <form className="stack" onSubmit={create} data-testid="start-form">
        <div>
          <p className="kicker">Host</p>
          <h1 style={{ fontSize: 46 }}>Open a table</h1>
        </div>
        <label className="field">
          <span>Your name</span>
          <input data-testid="name-input" value={name} onChange={(event) => setName(event.target.value)} maxLength={16} required placeholder="Fahim" autoComplete="nickname" />
        </label>
        <div className="field">
          <span>Players</span>
          <div className="segment segment-5" data-testid="player-count">
            {[2, 3, 4, 5, 6].map((value) => (
              <button key={value} type="button" className={count === value ? "on" : ""} onClick={() => setCount(value)}>{value}</button>
            ))}
          </div>
          <p className="hint">{count >= 5 ? "£900m each" : "£750m each"}</p>
        </div>
        <div className="field">
          <span>Mode</span>
          <button type="button" className={mode === "current" ? "mode on" : "mode"} data-testid="mode-current" onClick={() => chooseMode("current")}>
            <span className="swatch night" />
            <span><strong>Current players</strong><small>Tonight’s squads, under the lights.</small></span>
          </button>
          <button type="button" className={mode === "past" ? "mode on" : "mode"} data-testid="mode-past" onClick={() => chooseMode("past")}>
            <span className="swatch sepia" />
            <span><strong>Past and present</strong><small>Icons, heroes, and the players of now.</small></span>
          </button>
        </div>
        <div className="field">
          <span>Demo</span>
          <button
            type="button"
            className={demo ? "mode demo-toggle on" : "mode demo-toggle"}
            data-testid="demo-toggle"
            aria-pressed={demo}
            onClick={() => setDemo(!demo)}
          >
            <span className={demo ? "switch on" : "switch"} aria-hidden="true"><i /></span>
            <span>
              <strong>Demo with bots</strong>
              <small>
                {demo
                  ? `Just you against ${count - 1} ${count - 1 === 1 ? "bot" : "bots"}. No password, no friends needed.`
                  : "Off. Turn on to try a solo game against bots."}
              </small>
            </span>
          </button>
        </div>
        <button className="btn" data-testid="create-table" disabled={busy}>{demo ? "Start the demo" : "Create the table"}</button>
        <button className="btn ghost" type="button" onClick={() => { setScreen("home"); onPreview("current"); }}>Back</button>
      </form>
    );
  }

  if (screen === "join") {
    return (
      <form className="stack" onSubmit={join} data-testid="join-form">
        <div>
          <p className="kicker">Guest</p>
          <h1 style={{ fontSize: 46 }}>Join a table</h1>
        </div>
        <label className="field">
          <span>Your name</span>
          <input data-testid="join-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={16} required placeholder="Your name" autoComplete="nickname" />
        </label>
        <label className="field">
          <span>Password</span>
          <input data-testid="password-input" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} required placeholder="Password" autoCapitalize="characters" autoCorrect="off" spellCheck="false" />
        </label>
        <button className="btn" data-testid="join-table" disabled={busy}>Join the table</button>
        <button className="btn ghost" type="button" onClick={() => setScreen("home")}>Back</button>
      </form>
    );
  }

  return (
    <div className="stack" data-testid="home">
      <header className="hero">
        <p className="kicker">Same link · secret bids</p>
        <h1>Sealed XI</h1>
        <p className="lede">A live football auction for friends in the same room. Build your eleven. Outbid the table.</p>
      </header>
      <button className="btn" type="button" data-testid="start-game" onClick={() => setScreen("start")}>Start game</button>
      <button className="btn ghost" type="button" data-testid="join-game" onClick={() => setScreen("join")}>Join game</button>
    </div>
  );
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export function Lobby({ state, leave }) {
  const [copied, setCopied] = useState(false);
  const waiting = state.playerCount - state.players.length;
  const spaced = state.code.split("").join(" ");

  async function share() {
    const text = `Sealed XI. Open this link and tap Join. Password ${state.code}.`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Sealed XI", text, url: window.location.href });
        return;
      } catch {
        /* user cancelled or share failed */
      }
    }
    const ok = await copyText(`${text} ${window.location.href}`);
    setCopied(ok);
  }

  return (
    <div className="stack" data-testid="lobby">
      <div>
        <p className="kicker">{state.mode === "past" ? "Past and present" : "Current players"}</p>
        <h1 style={{ fontSize: 44 }}>The password</h1>
        <p className="lede">Everyone opens this same link, taps Join game, and enters this.</p>
      </div>
      <div className="code-card">
        <p className="label">Table password</p>
        <div className="code" data-testid="room-code">{spaced}</div>
        <div className="row-btns">
          <button className="btn ghost" type="button" data-testid="copy-code" onClick={async () => setCopied(await copyText(state.code))}>{copied ? "Copied" : "Copy"}</button>
          <button className="btn ghost" type="button" onClick={share}>Share</button>
        </div>
      </div>
      <div className="people">
        {state.players.map((player) => (
          <div key={player.id} className="person ready">
            <strong><i className="dot" />{player.name}{player.isYou ? " · you" : ""}</strong>
            <em>In</em>
          </div>
        ))}
        {Array.from({ length: waiting }, (_, index) => (
          <div key={index} className="person">
            <strong><i className="dot" />Empty seat</strong>
            <em>Waiting</em>
          </div>
        ))}
      </div>
      <p className="hint">{waiting === 1 ? "Waiting for 1 more player." : `Waiting for ${waiting} more players.`}</p>
      <button className="btn ghost" type="button" onClick={leave}>Leave table</button>
    </div>
  );
}

export function FormationPick({ state, send }) {
  const mine = state.players.find((player) => player.isYou);
  const [selected, setSelected] = useState(mine?.formationId || "442");
  const formation = formationById(selected) || FORMATIONS[0];
  const slots = formation.slots.map((slot, index) => ({ ...slot, slotId: `${index}`, player: null }));

  return (
    <div className="stack" data-testid="formation">
      <div>
        <p className="kicker">Before the auction</p>
        <h1 style={{ fontSize: 42 }}>Pick your shape</h1>
      </div>
      <div className="chips" data-testid="formation-list">
        {FORMATIONS.map((item) => (
          <button key={item.id} type="button" className={item.id === formation.id ? "on" : ""} data-testid={`formation-${item.id}`} onClick={() => setSelected(item.id)}>
            {item.name}
          </button>
        ))}
      </div>
      <Pitch slots={slots} label={formation.name} />
      {formationHasWingBack(formation) && (
        <p className="banner">Wing-back spots can be filled by the full-back or the wide midfielder on that side. The pool doesn’t list LWB or RWB on its own.</p>
      )}
      {mine?.formationLocked ? (
        <button className="btn ghost" type="button" data-testid="unlock-formation" onClick={() => send("unlockFormation")}>Change shape</button>
      ) : (
        <button className="btn" type="button" data-testid="lock-formation" onClick={() => send("lockFormation", { formationId: formation.id })}>
          Lock {formation.name}
        </button>
      )}
      <div className="status">
        {state.players.map((player) => (
          <span key={player.id} className={`pill ${player.formationLocked ? "locked" : "wait"}`}>
            {player.isYou ? "You" : player.name}{player.isBot ? " (bot)" : ""} · {player.formationLocked ? formationById(player.formationId)?.name : "Choosing"}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Results({ state, leave }) {
  const results = state.results;
  const lead = results.teams[0];
  const total = results.teams.length;
  const seenKey = "sxi-seen-" + state.code;
  const alreadySeen = (() => {
    try {
      return sessionStorage.getItem(seenKey) === "1" || sessionStorage.getItem("sxi-fast") === "1";
    } catch {
      return false;
    }
  })();
  const [shown, setShown] = useState(alreadySeen ? total : 0);
  useEffect(() => {
    if (shown >= total) {
      try {
        sessionStorage.setItem(seenKey, "1");
      } catch {
        /* ignore */
      }
      return undefined;
    }
    const timer = setTimeout(() => setShown((value) => value + 1), shown === 0 ? 900 : 2600);
    return () => clearTimeout(timer);
  }, [shown, total, seenKey]);
  const done = shown >= total;
  // Teams come out from the bottom of the table up, so the winner is the last one revealed.
  const visible = results.teams.map((team, index) => ({ team, index })).filter(({ index }) => index >= total - shown);
  return (
    <div className="stack" data-testid="results">
      {!done && (
        <div className="results-hero" data-testid="results-reveal">
          <p className="kicker">Every starting XI is full</p>
          <h2 style={{ fontFamily: "var(--display)", fontSize: 34, letterSpacing: "-0.05em", margin: "6px 0" }}>
            Revealing the teams… {shown}/{total}
          </h2>
          <button className="text-btn" type="button" data-testid="skip-reveal" onClick={() => setShown(total)}>Skip to the winner</button>
        </div>
      )}
      {done && <div className="results-hero">
        <p className="kicker">{results.coWinners ? "Shared win" : "Full time"}</p>
        <h2 style={{ fontFamily: "var(--display)", fontSize: 42, letterSpacing: "-0.05em", margin: "6px 0" }}>
          {results.coWinners ? "Level at the top" : `${results.teams.find((team) => team.winner)?.name || lead.name} wins`}
        </h2>
        <div className="rating">{results.best}</div>
        <p className="hint">Average EA FC rating of the starting XI, rounded. Bench not included.</p>
      </div>}
      {visible.slice().reverse().map(({ team, index }) => (
        <section key={team.playerId} className={team.winner ? "team-block winner" : "team-block"} data-testid={`team-${index}`}>
          <div className="team-head">
            <div>
              <p className="place">{team.winner ? "Winner" : `Team ${index + 1}`}</p>
              <h3>{team.name}{team.playerId === state.you.id ? " · you" : ""}{state.players.find((player) => player.id === team.playerId)?.isBot ? <span className="bot-tag">Bot</span> : null}</h3>
              <p className="quiet">{formationById(team.formationId)?.name} · £{team.budget}m left · avg {team.average}</p>
            </div>
            <div className="rating" style={{ fontSize: 42 }}>{team.rating}</div>
          </div>
          <Pitch slots={team.slots} showRatings label={`${team.name} eleven`} />
          {team.bench.length > 0 && (
            <div className="bench">
              <p className="label" style={{ marginTop: 10 }}>Bench</p>
              {team.bench.map((player) => (
                <div className="bench-row" key={player.id}>
                  <span>{player.name}</span>
                  <span className="quiet">{player.rating} · £{player.paid}m</span>
                </div>
              ))}
            </div>
          )}
        </section>
      ))}
      {done && <button className="btn" type="button" data-testid="new-game" onClick={leave}>New game</button>}
    </div>
  );
}

export function Frame({ state, onRules, onTeam, leave, children }) {
  const showTeam = Boolean(state?.squad) && state.phase !== "lobby";
  return (
    <>
      <div className="topbar">
        <div className="brand-lockup">
          <strong>Sealed XI</strong>
          {state?.code && (
            <span data-testid="table-code">
              {state.demo ? "Demo vs bots" : `Table ${state.code}`}
              {["bidding", "reveal", "placement"].includes(state.phase) && state.auctionNumber
                ? ` · Auction ${state.auctionNumber}`
                : ""}
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="text-btn plain" type="button" onClick={onRules}>Rules</button>
          {showTeam && (
            <button className="text-btn" type="button" data-testid="my-team" onClick={onTeam}>My XI</button>
          )}
        </div>
      </div>
      {children}
    </>
  );
}
