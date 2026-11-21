import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Colours live only in src/shared/theme.ts (ART.md rule: "A new colour gets a token first"). */
const ROOT = join(import.meta.dirname, '..', '..', 'src');
const ALLOWED = new Set([join(ROOT, 'shared', 'theme.ts')]);
const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|0x[0-9a-fA-F]{6}\b|rgba?\(/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|css|html)$/.test(p) ? [p] : [];
  });
}

describe('colour tokens', () => {
  it('no hard-coded colours outside theme.ts', () => {
    const offenders: string[] = [];
    for (const f of files(ROOT)) {
      if (ALLOWED.has(f) || f.endsWith('.test.ts')) continue;
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (HEX.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
