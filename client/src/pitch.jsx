import { shirtName } from "./flags.js";

export function Pitch({ slots, highlightIds, onSlot, showRatings, showPaid, label }) {
  const hot = highlightIds ? new Set(highlightIds) : null;
  return (
    <div className="pitch" aria-label={label || "Formation"}>
      <div className="grass" />
      <svg className="markings" viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden="true">
        <rect x="5" y="4" width="90" height="142" fill="none" />
        <line x1="5" y1="75" x2="95" y2="75" />
        <circle cx="50" cy="75" r="11" fill="none" />
        <circle cx="50" cy="75" r="0.8" fill="currentColor" stroke="none" />
        <rect x="24" y="4" width="52" height="20" fill="none" />
        <rect x="24" y="126" width="52" height="20" fill="none" />
        <rect x="36" y="4" width="28" height="8" fill="none" />
        <rect x="36" y="138" width="28" height="8" fill="none" />
      </svg>
      {slots.map((slot) => {
        const interactive = Boolean(onSlot && hot?.has(slot.slotId));
        const className = [
          "peg",
          slot.player ? "filled" : "empty",
          hot?.has(slot.slotId) ? "hot" : "",
          hot && !hot.has(slot.slotId) ? "dim" : "",
        ]
          .filter(Boolean)
          .join(" ");
        const body = (
          <>
            <span className="peg-role">{slot.role}</span>
            {slot.player && <span className="peg-name">{shirtName(slot.player.name)}</span>}
            {showRatings && slot.player && <span className="peg-rating">{slot.player.rating}</span>}
            {showPaid && slot.player && <span className="peg-paid">£{slot.player.paid}m</span>}
          </>
        );
        const style = { left: `${slot.x}%`, top: `${slot.y}%` };
        if (interactive) {
          return (
            <button key={slot.slotId} type="button" className={className} style={style} onClick={() => onSlot(slot)}>
              {body}
            </button>
          );
        }
        return (
          <div key={slot.slotId} className={className} style={style}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
