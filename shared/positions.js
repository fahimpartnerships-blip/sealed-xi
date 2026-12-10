/** Positions a slot will accept. Wing-backs are not tagged in the pool. */
export const SLOT_ACCEPT = {
  GK: ["GK"],
  LB: ["LB"],
  RB: ["RB"],
  CB: ["CB"],
  CDM: ["CDM"],
  CM: ["CM"],
  CAM: ["CAM"],
  LM: ["LM"],
  RM: ["RM"],
  LW: ["LW"],
  RW: ["RW"],
  ST: ["ST"],
  LWB: ["LB", "LM", "LWB"],
  RWB: ["RB", "RM", "RWB"],
};

const ACCEPT_SET = Object.fromEntries(
  Object.entries(SLOT_ACCEPT).map(([role, list]) => [role, new Set(list)]),
);

export const LINE_FOR = {
  GK: "Goalkeeper",
  CB: "Defence",
  LB: "Defence",
  RB: "Defence",
  LWB: "Defence",
  RWB: "Defence",
  CDM: "Midfield",
  CM: "Midfield",
  CAM: "Midfield",
  LM: "Midfield",
  RM: "Midfield",
  LW: "Attack",
  RW: "Attack",
  ST: "Attack",
};

export function playerFitsRole(positions, role) {
  const accept = ACCEPT_SET[role];
  if (!accept || !positions) return false;
  for (const position of positions) {
    if (accept.has(position)) return true;
  }
  return false;
}

export function lineFor(position) {
  return LINE_FOR[position] || "Player";
}
