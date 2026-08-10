import { policy } from "../config.js";
import { getLastProject } from "../db/log.js";

export type RoutedProject = {
  key: string;
  cwd: string;
};

function findByAliasOrKey(text: string): string | null {
  const lower = text.toLowerCase();
  for (const [key, project] of Object.entries(policy.projects)) {
    if (lower.includes(key.toLowerCase())) return key;
    for (const alias of project.aliases) {
      if (alias && lower.includes(alias.toLowerCase())) return key;
    }
  }
  return null;
}

export function routeProject(opts: {
  text: string;
  chatJid: string;
  projectHint: string | null;
}): RoutedProject {
  const fromText = findByAliasOrKey(opts.text);
  const fromHint =
    opts.projectHint && policy.projects[opts.projectHint]
      ? opts.projectHint
      : null;
  const fromLast = getLastProject(opts.chatJid);
  const lastValid =
    fromLast && policy.projects[fromLast] ? fromLast : null;

  const key =
    fromText ?? fromHint ?? lastValid ?? policy.defaultProject;
  const project = policy.projects[key];
  if (!project) {
    throw new Error(`Unknown project key: ${key}`);
  }
  return { key, cwd: project.cwd };
}
