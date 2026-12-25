import { describe, expect, it } from 'vitest';
import type { ProjectWithLatestDeployment } from '../../../frontend/lib/dashboard-types';
import { matchesQuery, matchesStatus, productionUrlOf, sortProjects } from '../../../frontend/lib/project-list';

const project = (name: string, status: string | null, day: number, extra = {}) =>
  ({
    id: name, name, slug: name, repoFullName: `me/${name}`, activeDeploymentId: null, createdAt: '2026-01-01T00:00:00Z',
    latestDeployment: status ? { id: `${name}-d`, status, url: null, createdAt: `2026-12-${day}T00:00:00Z` } : null,
    productionUrl: null, ...extra,
  }) as unknown as ProjectWithLatestDeployment;

const liveButFailed = project('beta', 'FAILED', 20, { productionUrl: 'https://beta.example' });
const all = [project('Alpha10', 'RUNNING', 12, { productionUrl: 'https://a.example' }), project('alpha2', 'BUILDING', 11), liveButFailed, project('new', null, 0)];
const names = (list: ProjectWithLatestDeployment[]) => list.map((p) => p.name);

describe('project list', () => {
  it('sorts by activity, natural name order and attention', () => {
    expect(names(sortProjects(all, 'recent'))).toEqual(['beta', 'Alpha10', 'alpha2', 'new']);
    expect(names(sortProjects(all, 'name'))).toEqual(['alpha2', 'Alpha10', 'beta', 'new']);
    expect(names(sortProjects(all, 'status'))).toEqual(['beta', 'alpha2', 'Alpha10', 'new']);
  });

  it('a live site whose newest build failed is both live and failed', () => {
    expect(matchesStatus(liveButFailed, 'live')).toBe(true);
    expect(matchesStatus(liveButFailed, 'failed')).toBe(true);
    expect(matchesStatus(liveButFailed, 'offline')).toBe(false);
  });

  it('falls back to the latest deployment when the API sends no productionUrl', () => {
    const old = project('old', 'RUNNING', 1, { productionUrl: undefined });
    old.latestDeployment!.url = 'https://old.example';
    expect(productionUrlOf(old)).toBe('https://old.example');
  });

  it('a deployment queued for hours needs attention and is not building', () => {
    const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
    const queued = (name: string, hoursAgo: number) => {
      const p = project(name, 'LAUNCHING', 1);
      p.latestDeployment!.createdAt = at(hoursAgo);
      return p;
    };
    const [stuck, waiting] = [queued('stuck', 3), queued('waiting', 0)];
    expect([stuck, waiting].map((p) => matchesStatus(p, 'building'))).toEqual([false, true]);
    expect(names(sortProjects([waiting, stuck], 'status'))).toEqual(['stuck', 'waiting']);
  });

  it('search needs every term', () => {
    expect(matchesQuery(liveButFailed, 'me bet')).toBe(true);
    expect(matchesQuery(liveButFailed, 'me alpha')).toBe(false);
  });
});
