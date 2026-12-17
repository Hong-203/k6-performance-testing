import { Options, Stage } from 'k6/options';

export type EnvName = 'dev' | 'staging' | 'uat' | 'prod';

export type ProfileName =
  | 'vu1'
  | 'smoke'
  | 'load5'
  | 'load'
  | 'load30'
  | 'load50'
  | 'load100'
  | 'load150'
  | 'stress'
  | 'spike'
  | 'soak';

export type AuthConfig =
  | { type: 'none' }
  | {
      type: 'static-bearer';
      tokenEnv?: string;
      headerName?: string;
      prefix?: string;
    }
  | {
      type: 'login-once-setup';
      loginPath: string;
      payload: Record<string, unknown>;
      tokenPath: string;
      headerName?: string;
      prefix?: string;
    }
  | {
      type: 'session-csrf';
      loginPath: string;
      mePath?: string;
      emailEnv?: string;
      passwordEnv?: string;
      cookieName?: string;
      csrfHeader?: string;
      sessionEnv?: string;
      csrfEnv?: string;
    };

export interface ServiceEnvConfig {
  env: EnvName;
  baseUrl: string;
  apiPrefix?: string;
  defaultHeaders?: Record<string, string>;
  auth?: AuthConfig;
  profiles?: Partial<Record<ProfileName, Stage[]>>;
  custom?: Record<string, unknown>;
}

export interface ServiceDefinition {
  name: string;
  description?: string;
  defaultEnv?: EnvName;
  envs: Partial<Record<EnvName, ServiceEnvConfig>>;
  thresholds?: Record<string, string[]>;
  /** Danh sách tên flow để tự động tách số liệu độ trễ từng chức năng trên báo cáo HTML */
  flows?: string[];
}

export interface ResolvedConfig {
  service: string;
  env: EnvName;
  profile: ProfileName;
  baseUrl: string;
  apiPrefix: string;
  apiBaseUrl: string;
  defaultHeaders: Record<string, string>;
  auth: AuthConfig;
  stages: Stage[];
  thresholds: Record<string, string[]>;
  flows: string[];
  tags: Record<string, string>;
  custom: Record<string, unknown>;
  skipMedia: boolean;
  includeReports: boolean;
  options: Options;
}
