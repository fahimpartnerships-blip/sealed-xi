import { useEffect, useState } from "react";
import { Auction } from "./auction.jsx";
import { FormationPick, Frame, Home, Lobby, MyTeam, Results, RulesSheet } from "./screens.jsx";
import { useTable } from "./useTable.js";

export function App() {
  const { state, error, setError, booting, send, leave } = useTable();
  const [preview, setPreview] = useState("current");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const mode = state?.mode || preview;

  useEffect(() => {
    document.documentElement.dataset.mode = mode === "past" ? "past" : "current";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "past" ? "#2a1012" : "#06110e");
    document.title = state?.phase === "results" ? "Sealed XI · Full time" : "Sealed XI";
  }, [mode, state?.phase]);

  useEffect(() => {
    if (state?.phase !== "placement") return undefined;
    if (state.placement?.yours) setTeamOpen(false);
    return undefined;
  }, [state?.phase, state?.placement?.yours]);

  let body;
  if (booting && !state) {
    body = (
      <div className="hero">
        <p className="kicker">Rejoining</p>
        <h1 style={{ fontSize: 48 }}>Finding your table…</h1>
      </div>
    );
  } else if (!state) {
    body = <Home send={send} onPreview={setPreview} />;
  } else if (state.phase === "lobby") {
    body = <Lobby state={state} leave={leave} />;
  } else if (state.phase === "formations") {
    body = <FormationPick state={state} send={send} />;
  } else if (state.phase === "results") {
    body = <Results state={state} leave={leave} />;
  } else {
    body = <Auction state={state} send={send} />;
  }

  return (
    <div className="atmosphere">
      <main className="phone">
        {error && (
          <div className="toast" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => setError("")}>OK</button>
          </div>
        )}
        <Frame state={state} onRules={() => setRulesOpen(true)} onTeam={() => setTeamOpen(true)} leave={leave}>
          {body}
        </Frame>
      </main>
      {rulesOpen && <RulesSheet onClose={() => setRulesOpen(false)} />}
      {teamOpen && state && (
        <MyTeam
          state={state}
          onClose={() => setTeamOpen(false)}
          onPlace={(slotId) => {
            send("placePlayer", { slotId });
            setTeamOpen(false);
          }}
        />
      )}
    </div>
  );
}
