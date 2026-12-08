import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { ROOT } from '../../../../server/src/core/load.ts';

describe('I3S shell fixture', () => {
  it('decodes the two-node fixture to known vertices and the monument base', () => {
    const venvPy = join(ROOT, '.geo/dc/venv/bin/python');
    const py = existsSync(venvPy) ? venvPy : 'python3';
    if (py === 'python3') {
      execFileSync('python3', ['-m', 'pip', 'install', '-q', '--break-system-packages', 'numpy', 'DracoPy'], {
        cwd: ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 180_000,
      });
    }
    const out = execFileSync(py, ['cities/dc/tests/bake/shell_i3s.py'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60_000,
    });
    if (!/dist_origin/.test(out)) throw new Error('fixture did not report the monument distance:\n' + out);
  }, 180_000);
});
