import { policy } from "../config.js";

export type RoutedProject = {
  key: string;
  cwd: string;
  multiRepo: boolean;
};

/** Longer aliases first so "app.strug.ca" wins over shorter tokens. */
function findByAliasOrKey(text: string): string | null {
  const lower = text.toLowerCase();
  const ranked: Array<{ key: string; alias: string }> = [];

  for (const [key, project] of Object.entries(policy.projects)) {
    if (key === "strug") continue; // never match default umbrella by name alone
    if (lower.includes(key.toLowerCase().replace(/_/g, " "))) {
      ranked.push({ key, alias: key });
    }
    for (const alias of project.aliases) {
      if (alias && lower.includes(alias.toLowerCase())) {
        ranked.push({ key, alias });
      }
    }
  }

  if (ranked.length === 0) return null;
  ranked.sort((a, b) => b.alias.length - a.alias.length);
  return ranked[0].key;
}

/**
 * Manager usually does not name a repo. Default = whole Strug tree.
 * Only pin a single repo when the message clearly matches an alias.
 * Do NOT reuse last project — that wrongly sticks after UI vs API questions.
 */
export function routeProject(opts: {
  text: string;
  chatJid: string;
  projectHint: string | null;
}): RoutedProject {
  void opts.chatJid;

  const fromText = findByAliasOrKey(opts.text);
  const fromHint =
    opts.projectHint &&
    opts.projectHint !== "strug" &&
    policy.projects[opts.projectHint]
      ? opts.projectHint
      : null;

  const key = fromText ?? fromHint ?? policy.defaultProject;
  const project = policy.projects[key];
  if (!project) {
    throw new Error(`Unknown project key: ${key}`);
  }

  return {
    key,
    cwd: project.cwd,
    multiRepo: key === "strug",
  };
}
