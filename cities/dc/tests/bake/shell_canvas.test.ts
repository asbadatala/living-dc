import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROOT } from '../../../../server/src/core/load.ts';

/** Local only. CI sets PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD and does not bake tiles. */
const enabled = process.env.DC_CANVAS === '1'
  && process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD !== '1'
  && existsSync(join(ROOT, 'web/public/city/meta.json'));

function waitFor(url: string, tries = 40): Promise<void> {
  return new Promise((resolve, reject) => {
    const tick = (n: number) => {
      fetch(url).then((r) => (r.ok ? resolve() : Promise.reject(new Error(String(r.status))))).catch(() => {
        if (n <= 0) reject(new Error('timeout ' + url));
        else setTimeout(() => tick(n - 1), 500);
      });
    };
    tick(tries);
  });
}

describe.skipIf(!enabled)('downtown shell in the browser', () => {
  it('draws buildings on a non-blank canvas with no console errors', async () => {
    const { chromium } = await import('playwright');
    const env = {
      ...process.env,
      CITY: 'dc',
      DISABLE_ADAPTERS: '.',
      DATA_DIR: '/tmp/dc-canvas-data',
    };
    const server: ChildProcess = spawn('npx', ['tsx', 'server/src/main.ts'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const web: ChildProcess = spawn('npx', ['vite', '--config', 'web/vite.config.ts', '--port', '5173', '--strictPort'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const stop = () => { server.kill('SIGTERM'); web.kill('SIGTERM'); };
    const errors: string[] = [];
    const missed: string[] = [];
    try {
      await waitFor('http://127.0.0.1:8787/api/health');
      await waitFor('http://127.0.0.1:5173/');
      const browser = await chromium.launch({
        headless: true,
        args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
      });
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.addInitScript(() => sessionStorage.setItem('lb.force', '1'));
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (msg) => {
        if (msg.type() === 'error' && !/Failed to load resource/i.test(msg.text())) errors.push(msg.text());
      });
      page.on('response', (res) => {
        if (res.status() >= 400) missed.push(`${res.status()} ${new URL(res.url()).pathname}`);
      });
      await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
      try {
        await page.waitForFunction(() => {
          const city = (window as unknown as { lb?: { e?: { city?: { tiles: Map<string, { kind: string; state: number; objs: { visible: boolean }[] }> } } } }).lb?.e?.city;
          if (!city) return false;
          let draws = 0;
          for (const t of city.tiles.values()) {
            if ((t.kind === 'b' || t.kind === 'm' || t.kind === 'l') && t.state === 2 && t.objs?.some((o) => o.visible)) draws += t.objs.length;
          }
          (window as unknown as { __draws?: number }).__draws = draws;
          return draws > 0;
        }, undefined, { timeout: 60_000 });
      } catch (err) {
        const snap = await page.evaluate(() => {
          const lb = (window as unknown as { lb?: { fallback?: string; e?: { city?: { stats?: () => unknown } } } }).lb;
          return { fallback: lb?.fallback ?? null, stats: lb?.e?.city?.stats?.() ?? null, title: document.title };
        }).catch(() => ({ fallback: 'evaluate failed', stats: null, title: '' }));
        throw new Error(`${String(err)}\npage ${JSON.stringify(snap)}\nconsole ${errors.join(' | ')}`);
      }
      const draws = await page.evaluate(() => (window as unknown as { __draws: number }).__draws);
      await page.waitForFunction(() => {
        const b = document.querySelector('.boot');
        return !b || b.classList.contains('out');
      }, undefined, { timeout: 20_000 });
      // The canvas never stops painting, so a locator screenshot waits forever to call it stable.
      const client = await page.context().newCDPSession(page);
      const shot = await client.send('Page.captureScreenshot', { format: 'png' });
      const png = Buffer.from(shot.data, 'base64');
      await browser.close();
      const { execFileSync } = await import('node:child_process');
      const py = existsSync(join(ROOT, '.geo/dc/venv/bin/python')) ? join(ROOT, '.geo/dc/venv/bin/python') : 'python3';
      const stats = execFileSync(py, ['-c', `
import sys
from PIL import Image
import io
im = Image.open(io.BytesIO(sys.stdin.buffer.read())).convert('RGB')
px = list(im.getdata())
colors = len(set(px[::17]))
mean = tuple(sum(c[i] for c in px) / len(px) for i in range(3))
var = sum(sum((c[i] - mean[i]) ** 2 for i in range(3)) for c in px) / len(px)
print(f'{im.size[0]} {im.size[1]} {colors} {var:.1f}')
`], { input: png, encoding: 'utf8' });
      const [w, h, colors, variance] = stats.trim().split(/\s+/).map(Number);
      process.stderr.write(`canvas ${w}x${h} sampled_colors ${colors} variance ${variance.toFixed(1)} building_draws ${draws}\n`);
      expect(draws).toBeGreaterThan(0);
      expect(colors).toBeGreaterThan(8);
      expect(variance).toBeGreaterThan(20);
      const optional = /favicon|\/city\/(years|tours|past|future|o|r|wiki)\//;
      const shellMiss = missed.filter((u) => !optional.test(u));
      expect(shellMiss, shellMiss.join('\n')).toEqual([]);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      stop();
    }
  }, 120_000);
});
