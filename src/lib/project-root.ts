/** The folder a project belongs to, remembered between launches. */
const ROOT_KEY = 'cutcube.last-project-root';

export interface ProjectLayout {
  root: string;
  workspace: string;
  database: string;
  objects: string;
  renders: string;
  exports: string;
}

export function rememberProjectRoot(root: string | null): void {
  if (root) localStorage.setItem(ROOT_KEY, root);
  else localStorage.removeItem(ROOT_KEY);
}

export function lastProjectRoot(): string | null {
  return localStorage.getItem(ROOT_KEY);
}
