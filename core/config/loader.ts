import { Options } from 'k6/options';
import { DEFAULT_HEADERS, DEFAULT_THRESHOLDS } from './defaults.ts';
import { EnvName, ProfileName, ResolvedConfig, ServiceDefinition } from './types.ts';
import { resolveStages } from '../profiles/load-profiles.ts';

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function normalizePrefix(prefix?: string): string {
  if (!prefix) return '';
  const cleaned = '/' + prefix.replace(/^\/+|\/+$/g, '');
  return cleaned === '/' ? '' : cleaned;
}

export function resolveServiceConfig(def: ServiceDefinition): ResolvedConfig {
  const env = ((__ENV.ENV || def.defaultEnv || 'dev').toLowerCase()) as EnvName;
  const profile = ((__ENV.PROFILE || __ENV.MODE || 'smoke').toLowerCase()) as ProfileName;

  const envCfg = def.envs[env];
  if (!envCfg) {
    const available = Object.keys(def.envs).join(', ');
    throw new Error(
      `[config] Service "${def.name}" does not define environment "${env}". Available: ${available}`
    );
  }

  const baseUrl = stripTrailingSlash(__ENV.BASE_URL || envCfg.baseUrl);
  const apiPrefix = normalizePrefix(envCfg.apiPrefix);
  const apiBaseUrl = `${baseUrl}${apiPrefix}`;

  const stages = resolveStages(profile, envCfg.profiles);
  const thresholds: Record<string, string[]> = {
    ...DEFAULT_THRESHOLDS,
    ...(def.thresholds || {}),
  };

  const tags: Record<string, string> = {
    service: def.name,
    env,
    profile,
  };
  if (__ENV.TEST_RUN_ID) {
    tags.test_run_id = __ENV.TEST_RUN_ID;
  }

  const options: Options = {
    stages,
    thresholds,
    tags,
  };

  return {
    service: def.name,
    env,
    profile,
    baseUrl,
    apiPrefix,
    apiBaseUrl,
    defaultHeaders: {
      ...DEFAULT_HEADERS,
      ...(envCfg.defaultHeaders || {}),
    },
    auth: envCfg.auth || { type: 'none' },
    stages,
    thresholds,
    tags,
    custom: envCfg.custom || {},
    skipMedia: String(__ENV.SKIP_MEDIA || __ENV.SKIP_SEGMENTS || 'false').toLowerCase() === 'true',
    includeReports: String(__ENV.INCLUDE_REPORTS || 'false').toLowerCase() === 'true',
    options,
  };
}
