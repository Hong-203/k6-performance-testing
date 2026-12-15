import { SharedArray } from 'k6/data';

/**
 * Load JSON array into k6 SharedArray (1 copy in memory across all VUs).
 * NOTE: Caller must pass a path resolvable by k6's init-time open().
 */
export function createSharedJson<T>(name: string, rawText: string): T[] {
  return new SharedArray(name, () => {
    const parsed = JSON.parse(rawText);
    return Array.isArray(parsed) ? parsed : [parsed];
  }) as unknown as T[];
}

/**
 * Lightweight CSV parser compatible with k6 Goja runtime (no external deps).
 */
export function parseCsv(csvText: string): Record<string, string>[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]);
  return lines.slice(1).map((line) => {
    const cols = splitRow(line);
    const row: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]] = cols[i] ?? '';
    }
    return row;
  });
}

export function createSharedCsv(name: string, rawCsv: string): Record<string, string>[] {
  return new SharedArray(name, () => parseCsv(rawCsv)) as unknown as Record<string, string>[];
}

export function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}
