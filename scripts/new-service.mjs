#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function toCamel(kebab) {
  return kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.name) {
  console.log(`
Usage:
  npm run new-service -- --name <service-kebab-name> [--base-url <url>] [--api-prefix <prefix>] [--openapi <path-to-openapi.json>]

Example:
  npm run new-service -- --name auth-service --base-url https://dev-auth.example.com --api-prefix /api/v1
  npm run new-service -- --name billing-api --openapi resources/openapi/openapi_billing.json
`);
  process.exit(args.help ? 0 : 1);
}

const serviceName = String(args.name).trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const templateDir = path.join(rootDir, 'services', '_template');
const targetDir = path.join(rootDir, 'services', serviceName);

if (fs.existsSync(targetDir)) {
  console.error(`Error: Service directory already exists: ${targetDir}`);
  process.exit(1);
}

fs.cpSync(templateDir, targetDir, { recursive: true });

let baseUrl = typeof args['base-url'] === 'string' ? args['base-url'] : 'https://api-dev.example.com';
let apiPrefix = typeof args['api-prefix'] === 'string' ? args['api-prefix'] : '/api/v1';
const openApiEndpoints = [];

if (typeof args.openapi === 'string') {
  const specPath = path.resolve(args.openapi);
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf-8'));
  const srvUrl = spec?.servers?.[0]?.url;
  if (srvUrl && typeof args['api-prefix'] !== 'string') {
    if (srvUrl.startsWith('http')) baseUrl = srvUrl;
    else apiPrefix = srvUrl;
  }
  for (const [p, methods] of Object.entries(spec.paths || {})) {
    for (const [m, op] of Object.entries(methods || {})) {
      if (op && typeof op === 'object' && !p.startsWith('/admin')) {
        openApiEndpoints.push({
          method: m.toUpperCase(),
          path: p,
          tags: op.tags || [],
          summary: op.summary || '',
        });
      }
    }
  }
  fs.writeFileSync(
    path.join(targetDir, 'data', 'openapi-public-endpoints.json'),
    JSON.stringify(openApiEndpoints, null, 2),
    'utf-8'
  );
}

const varName = `${toCamel(serviceName)}ServiceDef`;
const configContent = `import { ServiceDefinition } from '../../../core/config/types.ts';

export const ${varName}: ServiceDefinition = {
  name: '${serviceName}',
  description: 'Performance suite for ${serviceName}',
  defaultEnv: 'dev',
  flows: ['sample'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:api}': ['p(95)<500'],
    checks: ['rate>0.99'],
  },
  envs: {
    dev: {
      env: 'dev',
      baseUrl: '${baseUrl}',
      apiPrefix: '${apiPrefix}',
      auth: { type: 'none' },
    },
    staging: {
      env: 'staging',
      baseUrl: '${baseUrl}',
      apiPrefix: '${apiPrefix}',
      auth: { type: 'static-bearer', tokenEnv: 'API_TOKEN' },
    },
  },
};
`;
fs.writeFileSync(path.join(targetDir, 'config', 'index.ts'), configContent, 'utf-8');

const mainTestPath = path.join(targetDir, 'scenarios', 'main.test.ts');
let mainContent = fs.readFileSync(mainTestPath, 'utf-8');
mainContent = mainContent
  .replace(/templateServiceDef/g, varName)
  .replace(/template-items/g, `${serviceName}-items`);
fs.writeFileSync(mainTestPath, mainContent, 'utf-8');

const serviceReportDir = path.join(rootDir, 'reports', serviceName);
fs.mkdirSync(serviceReportDir, { recursive: true });
fs.writeFileSync(path.join(serviceReportDir, '.gitkeep'), '', 'utf-8');

console.log(`Created service "${serviceName}" at: ${targetDir}`);
console.log(`Created report dir: ${serviceReportDir}`);
if (openApiEndpoints.length > 0) {
  console.log(`Imported ${openApiEndpoints.length} public OpenAPI endpoints -> data/openapi-public-endpoints.json`);
}
console.log(`Next steps:
  1. Customize flows in: services/${serviceName}/flows/
  2. Run smoke test:     k6 run -e ENV=dev -e PROFILE=smoke services/${serviceName}/scenarios/main.test.ts
  3. Add "${serviceName}" to .github/workflows/perf-manual.yml and perf-nightly.yml`);
