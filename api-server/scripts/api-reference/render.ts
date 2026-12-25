import type { Express } from 'express';
import { z } from 'zod';
import { OTHER_ROUTES, TOKEN_ROUTES, type TokenRouteDoc } from './catalog';
import { isSessionOnly, listRoutes, rateLimitsOf, routeKey, schemasOf, scopesOf, type RegisteredRoute } from './route-inventory';

interface FieldSchema {
  type?: string;
  format?: string;
  enum?: string[];
  items?: FieldSchema;
  anyOf?: FieldSchema[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  properties?: Record<string, FieldSchema>;
  required?: string[];
}

function toFieldSchema(schema: z.ZodType): FieldSchema {
  return z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema._zod.def.type === 'date') Object.assign(jsonSchema, { type: 'string', format: 'date-time' });
    },
  }) as FieldSchema;
}

function typeName(field: FieldSchema): string {
  if (field.anyOf) return field.anyOf.map(typeName).join(' or ');
  if (field.enum) return 'string';
  if (field.type === 'array') return `${field.items ? typeName(field.items) : 'any'}[]`;
  if (field.format === 'uuid') return 'UUID';
  if (field.format === 'date-time') return 'ISO date';
  return field.type ?? 'any';
}

function notes(field: FieldSchema): string {
  const parts: string[] = [];
  const allowed = field.enum ?? field.items?.enum;
  if (allowed) parts.push(`One of ${allowed.map((value) => `\`${value}\``).join(', ')}`);
  if (field.type === 'integer' && field.minimum !== undefined) {
    // zod reports "no maximum" as the largest safe integer.
    const bounded = field.maximum !== undefined && field.maximum < Number.MAX_SAFE_INTEGER;
    parts.push(bounded ? `${field.minimum} to ${field.maximum}` : `At least ${field.minimum}`);
  }
  if (field.maxLength !== undefined) parts.push(`Up to ${field.maxLength} characters`);
  if (field.default !== undefined) parts.push(`Default \`${String(field.default)}\``);
  return parts.join('. ');
}

function fieldRows(route: RegisteredRoute): string[] {
  const rows: string[] = [];
  for (const schema of schemasOf(route)) {
    const request = toFieldSchema(schema);
    for (const [part, label] of [['params', 'path'], ['query', 'query'], ['body', 'body']] as const) {
      const section = request.properties?.[part];
      for (const [name, field] of Object.entries(section?.properties ?? {})) {
        const required = part === 'params' || (section?.required?.includes(name) ?? false);
        rows.push(`| \`${name}\` | ${label} | ${typeName(field)} | ${required ? 'Yes' : 'No'} | ${notes(field)} |`);
      }
    }
  }
  return rows;
}

function plural(count: number, unit: string): string {
  return count === 1 ? unit : `${count} ${unit}s`;
}

function limitText(route: RegisteredRoute): string {
  const limits = rateLimitsOf(route).map(
    ({ max, windowMinutes, per }) =>
      `${max} per ${windowMinutes % 60 === 0 ? plural(windowMinutes / 60, 'hour') : plural(windowMinutes, 'minute')} per ${per}`
  );
  return limits.join('; ');
}

function curl(route: RegisteredRoute): string {
  const url = route.path.replace(/:(\w+)/g, (_match, name: string) => `$${name.replace(/([A-Z])/g, '_$1').toUpperCase()}`);
  const method = route.method === 'GET' ? '' : `-X ${route.method} `;
  const lines = [`curl ${method}"$DREAMER_API_URL${url}"`, '  -H "Authorization: Bearer $DREAMER_TOKEN"'];
  if (schemasOf(route).some((schema) => toFieldSchema(schema).properties?.body)) {
    lines.push('  -H "Content-Type: application/json"', "  -d '{}'");
  }
  return ['```bash', lines.join(' \\\n'), '```'].join('\n');
}

function renderTokenRoute(route: RegisteredRoute, doc: TokenRouteDoc): string {
  const scopes = scopesOf(route)!;
  const rows = fieldRows(route);
  return [
    `### ${doc.title}`,
    `\`${route.method} ${route.path}\``,
    doc.summary,
    `- Scope: ${route.path === '/api/cli/whoami' ? 'any' : scopes.map((scope) => `\`${scope}\``).join(' or ')}\n- Rate limit: ${limitText(route)}`,
    ...(rows.length ? [['| Name | In | Type | Required | Notes |', '|---|---|---|---|---|', ...rows].join('\n')] : []),
    curl(route),
    `Answers \`${doc.status}\`:`,
    ['```json', JSON.stringify(doc.example, null, 2), '```'].join('\n'),
  ].join('\n\n');
}

const INTRO = `# API Reference

Everything you can do over HTTP with an API token. This page is generated from the API's own routes, so it always matches the code.

## Authentication

Send a token in the \`Authorization\` header of every request. Create one in **Account → API tokens**, or run \`dreamer login\`. See [API tokens](./tokens.md) for scopes and safety.

\`\`\`bash
export DREAMER_API_URL=https://api.example.com   # your Dreamer API
export DREAMER_TOKEN=dr_...                      # from your secret store

curl "$DREAMER_API_URL/api/cli/whoami" -H "Authorization: Bearer $DREAMER_TOKEN"
\`\`\`

Requests and responses are JSON. Send \`Content-Type: application/json\` with a body.

## Errors

Every error has the same shape. \`code\` is stable, \`error\` is for people, and \`requestId\` helps when you report a problem.

\`\`\`json
{
  "error": "This token needs the deployments:write scope",
  "code": "INSUFFICIENT_SCOPE",
  "requestId": "1f0c0a52-7f52-4a43-9f4e-0f0d5d3d7a10"
}
\`\`\`

| Status | Code | Meaning |
|---|---|---|
| 400 | \`VALIDATION_ERROR\` | A parameter or the body is not valid |
| 401 | \`API_TOKEN_INVALID\` | Not a token we know |
| 401 | \`API_TOKEN_EXPIRED\` | Past its expiry date |
| 401 | \`API_TOKEN_REVOKED\` | Revoked in Account |
| 403 | \`INSUFFICIENT_SCOPE\` | The token lacks the scope this endpoint needs |
| 403 | \`API_TOKEN_NOT_ALLOWED\` | This endpoint only works with a signed-in dashboard session |
| 404 | \`PROJECT_NOT_FOUND\`, \`DEPLOYMENT_NOT_FOUND\` | It doesn't exist, or it isn't yours |
| 409 | varies | It can't be done in the current state |
| 429 | \`RATE_LIMITED\` | Slow down. The \`RateLimit-Reset\` header says for how many seconds |`;

/** Throws, listing every problem, when the routes and the catalog don't match. */
export function renderApiReference(app: Express): string {
  const byKey = new Map<string, { token?: RegisteredRoute; other?: RegisteredRoute }>();
  for (const route of listRoutes(app)) {
    const entry = byKey.get(routeKey(route)) ?? {};
    entry[scopesOf(route) ? 'token' : 'other'] = route;
    byKey.set(routeKey(route), entry);
  }

  const problems: string[] = [];
  const documented = new Set<string>();
  const take = (key: string, kind: 'token' | 'other') => {
    if (documented.has(key)) problems.push(`${key} is documented twice`);
    documented.add(key);
    const route = byKey.get(key)?.[kind];
    if (!route) problems.push(`${key} is documented ${kind === 'token' ? 'as open to API tokens' : ''} but no such route is registered`);
    if (kind === 'other' && byKey.get(key)?.token) problems.push(`${key} is open to API tokens; document it in TOKEN_ROUTES`);
    return route;
  };

  const tokenSections = TOKEN_ROUTES.map(({ title, routes }) =>
    [
      `## ${title}`,
      ...Object.entries(routes).flatMap(([key, doc]) => {
        const route = take(key, 'token');
        return route ? [renderTokenRoute(route, doc)] : [];
      }),
    ].join('\n\n')
  );
  const otherSections = OTHER_ROUTES.map(({ title, routes }) =>
    [
      `### ${title}`,
      [
        '| Method | Path | Access | What it does |',
        '|---|---|---|---|',
        ...Object.entries(routes).flatMap(([key, summary]) => {
          const route = take(key, 'other');
          return route ? [`| ${route.method} | \`${route.path}\` | ${isSessionOnly(route) ? 'Session' : 'Public'} | ${summary} |`] : [];
        }),
      ].join('\n'),
    ].join('\n\n')
  );

  for (const key of byKey.keys()) if (!documented.has(key)) problems.push(`${key} is not documented`);
  if (problems.length) {
    throw new Error(`The API reference is out of date. Fix scripts/api-reference/catalog.ts:\n- ${problems.join('\n- ')}`);
  }

  return [
    INTRO,
    ...tokenSections,
    '## Not available to tokens',
    "API tokens are refused here with `API_TOKEN_NOT_ALLOWED`, or the endpoint needs no credentials at all. The dashboard uses these; they can change without notice.",
    ...otherSections,
  ].join('\n\n') + '\n';
}
