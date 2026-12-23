import { describe, it, expect } from 'vitest';
import {
  deploymentOutputPrefix,
  isLegacyOutputPrefix,
  isPerDeploymentKey,
  legacyOutputPrefix,
} from '@api/deployments/output-layout';

const ID = '6f1c2b1e-8d7a-4c1b-9b7e-0a1b2c3d4e5f';

describe('output layout', () => {
  it('per-deployment prefix is __outputs/{slug}/{deploymentId}/', () => {
    expect(deploymentOutputPrefix('demo-app', ID)).toBe(`__outputs/demo-app/${ID}/`);
  });

  it('legacy prefix is the project root', () => {
    expect(legacyOutputPrefix('demo-app')).toBe('__outputs/demo-app/');
    expect(isLegacyOutputPrefix('__outputs/demo-app/', 'demo-app')).toBe(true);
    expect(isLegacyOutputPrefix(null, 'demo-app')).toBe(true);
    expect(isLegacyOutputPrefix(`__outputs/demo-app/${ID}/`, 'demo-app')).toBe(false);
  });

  it('tells per-deployment keys apart from legacy root content', () => {
    expect(isPerDeploymentKey(`__outputs/demo-app/${ID}/index.html`, 'demo-app')).toBe(true);
    expect(isPerDeploymentKey(`__outputs/demo-app/${ID}/assets/a-1b2c3d4e.js`, 'demo-app')).toBe(true);
    expect(isPerDeploymentKey('__outputs/demo-app/index.html', 'demo-app')).toBe(false);
    expect(isPerDeploymentKey('__outputs/demo-app/assets/app.js', 'demo-app')).toBe(false);
    // A file named like a uuid at the root is not a folder.
    expect(isPerDeploymentKey(`__outputs/demo-app/${ID}`, 'demo-app')).toBe(false);
    // Another project's keys are never "ours".
    expect(isPerDeploymentKey(`__outputs/other/${ID}/index.html`, 'demo-app')).toBe(false);
  });
});
