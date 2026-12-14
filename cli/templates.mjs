const recipes = [
  {
    id: "platform",
    description: "2D platform game with editable maps and timed routes",
    create: "platform --file recipes/bellrise.json --out hills",
    inspect:
      "platform --file recipes/bellrise.json --routes recipes/bellrise-routes.json --build hills",
  },
  {
    id: "collect",
    description: "2D pickup game with rules, keyboard and touch",
    create: "init Orchard --template collect --seed 42",
    inspect: "inspect rules --project Orchard",
  },
  {
    id: "prism",
    description: "2D spatial puzzle with solver",
    create: "init Prism --template prism",
    inspect: "solve --project Prism",
  },
  {
    id: "adventure",
    description:
      "3D missions with branching routes, waypoint dialogue and audio",
    create: "adventure build --file recipes/post.json",
    inspect: "adventure verify",
  },
  {
    id: "turns",
    description:
      "Turn-based game with clickable scene hotspots, meter costs, conditional destinations and multiple endings",
    create:
      "studio --file recipes/studio.json --player --rules recipes/crossing.json --out game",
    inspect:
      "studio --file recipes/studio.json --player --rules recipes/crossing.json --dry-run",
  },
  {
    id: "studio",
    description: "Animated 2D scene with camera and dialogue",
    create: "studio --file recipes/studio.json",
    inspect: "studio --file recipes/studio.json --dry-run",
    proposal: "recipes/crossing-edits.json",
  },
];

const names = {
  platform: "Hills",
  collect: "Orchard",
  prism: "Prism",
  adventure: "Island",
  turns: "Crossing",
  studio: "Scene",
};
export const catalog = recipes.map(({ id, create, inspect, ...details }) => {
  const name = names[id];
  return {
    id,
    ...details,
    checks: {
      verify: [id === "adventure" ? "webgl2" : "chromium"],
      speech:
        id === "adventure"
          ? ["flite", "espeak-ng"]
          : ["studio", "turns"].includes(id)
            ? ["flite"]
            : [],
    },
    patchSchema:
      id === "prism" ? "scene" : id === "collect" ? "patch" : "source-patch",
    create:
      "init " +
      name +
      " --template " +
      id +
      (id === "collect" ? " --seed 42" : ""),
    inspect: "inspect --project " + name,
    validate: "validate --project " + name,
    play: "play --project " + name,
    build: "build --project " + name,
    verify: "verify --project " + name,
    review: "verify --project " + name + " --review screens",
    ...(["collect", "prism"].includes(id)
      ? {}
      : { example: { create, inspect } }),
  };
});
