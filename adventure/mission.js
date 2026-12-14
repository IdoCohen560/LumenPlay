// Defaults for the original schema. Routes reference the light array by index.
export function defaultMission(game) {
  const stops = game.lights.map((_, i) => i);
  const route = (order) => ({
    label: game.lights[order[0]].name + " first",
    stops: order,
    finish: "home",
    ending: "Lights delivered",
  });
  return {
    badge: "NIGHT MAIL",
    subtitle: "A MOONLIT DELIVERY",
    intro:
      "Carry a little starlight to the forest. Light every lantern and gather golden fireflies on the way home.",
    start: "Start delivery",
    home: "Post office",
    objective: "Deliver to",
    pause: "Mail on hold",
    progress: "lanterns lit",
    routes: [route(stops), route([...stops].reverse())],
  };
}

export const defaultQuality = Object.freeze({
  targetHz: 60,
  antialias: true,
  resolution: "auto",
  shadows: "auto",
});

// Physical KeyboardEvent.code values. Keep browser navigation and menu keys free.
export const movementCodes = [
  "ArrowUp",
  "ArrowLeft",
  "ArrowDown",
  "ArrowRight",
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => "Key" + letter),
  "ShiftLeft",
  "ShiftRight",
  "Space",
];
export const defaultControls = {
  up: ["ArrowUp", "KeyW"],
  left: ["ArrowLeft", "KeyA"],
  down: ["ArrowDown", "KeyS"],
  right: ["ArrowRight", "KeyD"],
  run: ["ShiftLeft", "ShiftRight"],
  gamepad: "standard",
};

// A finished delivery is cleared. A return-home route can have every
// lantern lit and still be in progress on its final leg.
export function validDelivery(value, routes, flyCount) {
  if (value === null) return true;
  if (!value || typeof value !== "object") return false;
  const { branch, completed, found, elapsedMs } = value;
  if (!Number.isInteger(branch) || branch < 0 || branch >= routes.length)
    return false;
  const route = routes[branch];
  return (
    Number.isInteger(completed) &&
    completed >= 0 &&
    completed < route.stops.length + Number(route.finish === "home") &&
    Number.isSafeInteger(elapsedMs) &&
    elapsedMs >= 0 &&
    Array.isArray(found) &&
    found.length <= flyCount &&
    new Set(found).size === found.length &&
    found.every((id) => Number.isInteger(id) && id >= 0 && id < flyCount)
  );
}
