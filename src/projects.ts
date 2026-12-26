/** Rules about archived projects. Pure: the server and the dashboard both use it. */
import type { Project } from "./store.js";

type Known = Record<string, Pick<Project, "archivedAt">>;

export function isArchived(projects: Known, name: string | null | undefined): boolean {
  return !!name && Object.hasOwn(projects, name) && !!projects[name]!.archivedAt;
}

/** Work for this name must not start: the project is archived or no longer on the list. No project = never held. */
export function onHold(projects: Known, name: string | null | undefined): boolean {
  return !!name && (!Object.hasOwn(projects, name) || !!projects[name]!.archivedAt);
}

export function activeProjects<P extends Pick<Project, "archivedAt">>(projects: Record<string, P>): Record<string, P> {
  return Object.fromEntries(Object.entries(projects).filter(([, p]) => !p.archivedAt));
}
