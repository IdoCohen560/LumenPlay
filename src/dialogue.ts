export interface Choice {
  id: string;
  labels: Record<string, string>;
  to: string;
  requires: string[];
  sets: string[];
}
export interface Script {
  revision: string;
  start: string;
  locale: string;
  nodes: { id: string; choices: Choice[] }[];
  lines: {
    id: string;
    locale: string;
    speaker: string;
    text: string;
    audio: string | null;
    duration: number;
  }[];
}
export interface Bookmark {
  version: 1;
  revision: string;
  locale: string;
  history: string[];
  skipped: boolean;
}
export function conversation(script: Script, saved?: Bookmark) {
  const nodes = new Map(script.nodes.map((n) => [n.id, n]));
  if (!nodes.has(script.start) || nodes.size !== script.nodes.length)
    throw Error("invalid graph");
  const flags = new Set<string>();
  const history: string[] = [];
  let current = script.start,
    locale = script.locale,
    skipped = false;
  function language(value: string) {
    if (typeof value !== "string" || !/^[a-z]{2}(-[A-Z]{2})?$/.test(value))
      throw Error("locale");
    locale = value;
    skipped = false;
  }
  function available() {
    return nodes
      .get(current)!
      .choices.filter((c) => c.requires.every((f) => flags.has(f)));
  }
  function choose(id: string) {
    const choice = available().find((c) => c.id === id);
    if (!choice || !nodes.has(choice.to) || history.length >= 256)
      throw Error("invalid choice");
    history.push(id);
    for (const f of choice.sets) flags.add(f);
    current = choice.to;
    skipped = false;
  }
  if (saved !== undefined) {
    if (
      !saved ||
      saved.version !== 1 ||
      saved.revision !== script.revision ||
      !Array.isArray(saved.history) ||
      saved.history.length > 256 ||
      typeof saved.skipped !== "boolean"
    )
      throw Error("invalid bookmark");
    language(saved.locale);
    for (const id of saved.history) choose(id);
    skipped = saved.skipped;
  }
  function view() {
    const order = [locale, locale.split("-")[0], script.locale];
    const line = order
      .map((lang) =>
        script.lines.find((l) => l.id === current && l.locale === lang),
      )
      .find(Boolean);
    if (!line) throw Error("missing translation");
    const choices = available().map((c) => {
      const lang = order.find((l) => Object.hasOwn(c.labels, l));
      if (!lang) throw Error("missing choice translation");
      return { id: c.id, label: c.labels[lang] };
    });
    return {
      ...line,
      audio: skipped ? null : line.audio,
      skipped,
      choices,
      flags: [...flags].sort(),
    };
  }
  return {
    language,
    view,
    choose,
    skip() {
      skipped = true;
    },
    save(): Bookmark {
      return {
        version: 1,
        revision: script.revision,
        locale,
        history: history.slice(),
        skipped,
      };
    },
  };
}
