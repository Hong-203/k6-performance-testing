import { Stage } from 'k6/options';
import { ProfileName } from '../config/types.ts';

export const DEFAULT_LOAD_PROFILES: Record<ProfileName, Stage[]> = {
  vu1: [
    { duration: '1s', target: 1 },
    { duration: '35s', target: 1 },
  ],
  smoke: [
    { duration: '25s', target: 3 },
  ],
  load5: [
    { duration: '15s', target: 5 },
    { duration: '2m', target: 5 },
    { duration: '10s', target: 0 },
  ],
  load: [
    { duration: '1m', target: 30 },
    { duration: '3m', target: 30 },
    { duration: '30s', target: 0 },
  ],
  load30: [
    { duration: '1m', target: 30 },
    { duration: '3m', target: 30 },
    { duration: '30s', target: 0 },
  ],
  load50: [
    { duration: '30s', target: 50 },
    { duration: '2m30s', target: 50 },
    { duration: '20s', target: 0 },
  ],
  load100: [
    { duration: '1m', target: 100 },
    { duration: '3m', target: 100 },
    { duration: '30s', target: 0 },
  ],
  load150: [
    { duration: '1m', target: 150 },
    { duration: '3m', target: 150 },
    { duration: '30s', target: 0 },
  ],
  stress: [
    { duration: '1m', target: 30 },
    { duration: '1m', target: 60 },
    { duration: '1m', target: 100 },
    { duration: '1m', target: 150 },
    { duration: '30s', target: 0 },
  ],
  spike: [
    { duration: '30s', target: 10 },
    { duration: '15s', target: 150 },
    { duration: '1m', target: 150 },
    { duration: '30s', target: 10 },
  ],
  soak: [
    { duration: '2m', target: 40 },
    { duration: '30m', target: 40 },
    { duration: '2m', target: 0 },
  ],
};

export function resolveStages(
  profile: ProfileName,
  serviceOverrides?: Partial<Record<ProfileName, Stage[]>>
): Stage[] {
  // Cho phép override nhanh qua CLI: -e VUS=50 -e DURATION=2m
  if (__ENV.VUS) {
    const vus = Math.max(1, parseInt(__ENV.VUS, 10) || 1);
    const dur = __ENV.DURATION || '1m';
    return [
      { duration: '5s', target: vus },
      { duration: dur, target: vus },
      { duration: '5s', target: 0 },
    ];
  }

  if (serviceOverrides && serviceOverrides[profile]) {
    return serviceOverrides[profile]!;
  }

  return DEFAULT_LOAD_PROFILES[profile] || DEFAULT_LOAD_PROFILES.smoke;
}
