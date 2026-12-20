import type { PrismaMock } from './prisma.mock';

/**
 * A tiny in-memory Deployment/Project table behind the hand-rolled Prisma
 * mock, for tests of the status machine (claimTransition, stop, promote,
 * handleImageReady). Conditional updates behave like Postgres': an
 * `updateMany` whose WHERE no longer matches changes nothing and reports
 * count 0, which is exactly what a lost race looks like.
 *
 * It also enforces the hosted platform's transition graph (local-engine has
 * no DB trigger; claimTransition's EVENT_FROM is the guard), throwing the
 * same message, so a test fails loudly if the code ever attempts an
 * illegal transition.
 */

type Row = Record<string, any>;

const ALLOWED: Record<string, string[]> = {
  QUEUED: ['LAUNCHING', 'CANCELLED', 'FAILED'],
  LAUNCHING: ['BUILDING', 'FAILED', 'STOPPED', 'CANCELLED'],
  BUILDING: ['UPLOADING', 'STARTING', 'RUNNING', 'FAILED', 'STOPPED'],
  UPLOADING: ['RUNNING', 'FAILED', 'STOPPED'],
  STARTING: ['RUNNING', 'FAILED', 'STOPPED'],
  RUNNING: ['SLEEPING', 'STOPPED', 'FAILED', 'READY'],
  READY: ['RUNNING', 'STOPPED', 'FAILED'],
  SLEEPING: ['WAKING', 'STOPPED'],
  WAKING: ['RUNNING', 'FAILED', 'STOPPED'],
  STOPPED: [],
  FAILED: [],
  CANCELLED: [],
};

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return (cond.in as unknown[]).includes(row[key]);
      if ('notIn' in cond) return !(cond.notIn as unknown[]).includes(row[key]);
      return true; // relation filters etc. — not modelled
    }
    return (row[key] ?? null) === cond;
  });
}

function pick(row: Row, select?: Record<string, boolean>): Row {
  if (!select) return { ...row };
  return Object.fromEntries(Object.keys(select).map((k) => [k, row[k]]));
}

export function baseDeployment(overrides: Row = {}): Row {
  return {
    id: 'dep',
    projectId: 'project-1',
    slug: 'fuzzy-cat-42',
    status: 'QUEUED',
    cancelRequested: false,
    type: 'STATIC',
    framework: 'REACT_VITE',
    environment: 'PRODUCTION',
    branch: 'main',
    commitHash: 'abc1234def5678',
    commitMessage: null,
    commitAuthor: null,
    deployedById: 'user-1',
    url: null,
    buildContainerId: null,
    imageUri: null,
    appContainerId: null,
    appContainerName: null,
    appUrl: null,
    outputPrefix: null,
    errorMessage: null,
    errorCode: null,
    errorStep: null,
    buildDurationMs: null,
    uploadedFileCount: null,
    imageSizeBytes: null,
    triggeredBy: 'manual',
    queuedAt: new Date('2026-12-01T00:00:00Z'),
    buildStartedAt: null,
    buildFinishedAt: null,
    deployedAt: null,
    stoppedAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    isPinned: false,
    outputDeletedAt: null,
    promotedAt: null,
    stateTransitions: [],
    ...overrides,
  };
}

export function installDeploymentStore(prismaMock: PrismaMock) {
  const deployments = new Map<string, Row>();
  const projects = new Map<string, Row>();
  const transitions: Row[] = [];
  /** Runs right before the next updateMany on a deployment — simulates a concurrent writer winning first. */
  let beforeNextDeploymentUpdate: (() => void) | null = null;

  function applyDeploymentUpdate(row: Row, data: Row) {
    if ('status' in data && data.status !== row.status) {
      if (!ALLOWED[row.status]?.includes(data.status)) {
        const err = new Error(`Invalid deployment status transition from ${row.status} to ${data.status}`);
        (err as any).code = 'P0001';
        throw err;
      }
    }
    for (const [k, v] of Object.entries(data)) if (v !== undefined) row[k] = v;
  }

  const d = prismaMock.deployment as any;
  d.findUnique.mockImplementation(async ({ where, select }: Row) => {
    const row = deployments.get(where.id);
    return row ? pick(row, select) : null;
  });
  d.findUniqueOrThrow.mockImplementation(async ({ where }: Row) => {
    const row = deployments.get(where.id);
    if (!row) throw new Error('not found');
    return { ...row };
  });
  d.findFirst.mockImplementation(async ({ where }: Row) => {
    const row = [...deployments.values()].find((r) => matches(r, { id: where.id }));
    return row ? { ...row } : null;
  });
  d.findMany.mockImplementation(async ({ where, select }: Row = {}) => {
    const { OR, ...rest } = where ?? {};
    return [...deployments.values()]
      .filter((r) => matches(r, rest) && (!OR || (OR as Row[]).some((w) => matches(r, w))))
      .map((r) => pick(r, select));
  });
  d.updateMany.mockImplementation(async ({ where, data }: Row) => {
    if (beforeNextDeploymentUpdate) {
      const hook = beforeNextDeploymentUpdate;
      beforeNextDeploymentUpdate = null;
      hook();
    }
    let count = 0;
    for (const row of deployments.values()) {
      if (matches(row, where)) {
        applyDeploymentUpdate(row, data);
        count++;
      }
    }
    return { count };
  });
  d.update.mockImplementation(async ({ where, data }: Row) => {
    const row = deployments.get(where.id);
    if (!row) throw new Error('not found');
    applyDeploymentUpdate(row, data);
    return { ...row };
  });

  const p = prismaMock.project as any;
  p.findUnique.mockImplementation(async ({ where, select }: Row) => {
    const row = projects.get(where.id);
    return row ? pick(row, select) : null;
  });
  p.updateMany.mockImplementation(async ({ where, data }: Row) => {
    let count = 0;
    for (const row of projects.values()) {
      if (matches(row, where)) {
        Object.assign(row, data);
        count++;
      }
    }
    return { count };
  });
  p.update.mockImplementation(async ({ where, data }: Row) => {
    const row = projects.get(where.id);
    if (!row) throw new Error('not found');
    Object.assign(row, data);
    return { ...row };
  });

  (prismaMock.deploymentStateTransition.create as any).mockImplementation(async ({ data }: Row) => {
    transitions.push(data);
    return data;
  });

  return {
    deployments,
    projects,
    transitions,
    addDeployment(overrides: Row) {
      const row = baseDeployment(overrides);
      deployments.set(row.id, row);
      return row;
    },
    addProject(overrides: Row) {
      const row = { id: 'project-1', slug: 'demo-app', activeDeploymentId: null, deletedAt: null, ...overrides };
      projects.set(row.id, row);
      return row;
    },
    get(id: string) {
      return deployments.get(id)!;
    },
    /** Make a concurrent writer win just before the code's next conditional update. */
    raceBeforeNextUpdate(hook: () => void) {
      beforeNextDeploymentUpdate = hook;
    },
  };
}
