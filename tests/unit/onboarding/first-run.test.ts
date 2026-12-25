import { describe, expect, it } from 'vitest';
import { nextFirstRunStep, showsFirstRun } from '../../../frontend/lib/first-run';

describe('first run', () => {
  const base = { gitTokenSet: false, project: null, deployment: null, hasBeenLive: false };
  it('moves on from what the user has done, and never shows to someone who was live', () => {
    expect(nextFirstRunStep(base)).toBe('token');
    expect(nextFirstRunStep({ ...base, gitTokenSet: true })).toBe('project');
    expect(nextFirstRunStep({ ...base, project: { id: 'p', name: 'x' } })).toBe('live');
    expect(showsFirstRun(base)).toBe(true);
    expect(showsFirstRun({ ...base, hasBeenLive: true })).toBe(false);
  });
});
