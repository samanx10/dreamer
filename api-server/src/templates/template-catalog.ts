import type { FrameworkPresetId } from '../build-config/framework-presets';

export interface Template {
  /** Also the end of the repository name. */
  id: string;
  name: string;
  description: string;
  /** What the detector must resolve this template to. The unit tests hold it to that. */
  presetId: FrameworkPresetId;
}

/**
 * Templates Dreamer can deploy. Express is deliberately missing: a
 * server needs the DYNAMIC (Docker image) pipeline, and build-engine only
 * generates a Dockerfile for Next.js (dockerfile-resolver.js), so an Express
 * app would fail to build. Add it here once that exists.
 */
export const TEMPLATES: readonly Template[] = [
  { id: 'vite-react', name: 'React', description: 'React and Vite', presetId: 'vite' },
  { id: 'vue', name: 'Vue', description: 'Vue 3 and Vite', presetId: 'vite' },
  { id: 'svelte', name: 'Svelte', description: 'Svelte 5 and Vite', presetId: 'vite' },
  { id: 'next-static', name: 'Next.js', description: 'Static export', presetId: 'nextjs-static' },
];

/** Under TEMPLATE_REPO_OWNER: public, and marked as a template repository on GitHub. */
export function templateRepoName(id: string): string {
  return `dreamer-starter-${id}`;
}
