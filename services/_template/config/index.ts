import { ServiceDefinition } from '../../../core/config/types.ts';

export const templateServiceDef: ServiceDefinition = {
  name: 'sample-service',
  description: 'Template service definition — copy and customize for each new microservice',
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
      baseUrl: 'https://test-api.k6.io',
      apiPrefix: '',
      auth: { type: 'none' },
    },
    staging: {
      env: 'staging',
      baseUrl: 'https://test-api.k6.io',
      apiPrefix: '',
      auth: { type: 'static-bearer', tokenEnv: 'API_TOKEN' },
    },
  },
};
