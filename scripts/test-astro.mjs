import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const versions = { 5: '5.18.2', 6: '6.4.8' };
const version = versions[process.argv[2]];
assert.ok(version, 'Pass Astro major 5 or 6');
const root = fileURLToPath(new URL('..', import.meta.url));
const work = await mkdtemp(join(tmpdir(), 'portfolio-astro-'));
const npm = (args, cwd) => execFileSync('npm', args, { cwd, encoding: 'utf8' });
const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');

try {
  const [packed] = JSON.parse(npm(['pack', '--json', '--pack-destination', work], root));
  assert.ok(packed.files.every(file => !file.path.startsWith('node_modules/')));
  await cp(join(root, 'tests/astro-fixture'), work, { recursive: true });
  await writeFile(join(work, 'package.json'), JSON.stringify({
    private: true,
    type: 'module',
    dependencies: { astro: version, 'portfolio-network': 'file:./' + packed.filename },
  }));
  npm(['install', '--prefer-online', '--ignore-scripts', '--no-audit', '--no-fund'], work);
  const astro = JSON.parse(await readFile(join(work, 'node_modules/astro/package.json'), 'utf8'));
  assert.equal(astro.version, version);
  const bin = typeof astro.bin === 'string' ? astro.bin : astro.bin.astro;
  execFileSync(process.execPath, [join(work, 'node_modules/astro', bin), 'build'], {
    cwd: work,
    env: { ...process.env, PN_FIXTURE_DIR: join(root, 'fixtures'), ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: 'inherit',
  });
  const htmlPath = name => join(work, 'dist', name, 'index.html');
  const html = name => readFile(htmlPath(name), 'utf8');
  for (const scenario of [
    'empty', 'expired', 'global-off', 'site-off', 'malicious-href', 'self-promo', 'future-major',
    'oversized', 'reciprocal', 'timeout', 'locally-disabled', 'inbox',
  ]) {
    assert.doesNotMatch(await html(scenario), /data-pn-/i, scenario + ' must not render network markup');
  }
  for (const scenario of ['placement-off', 'ending-soon', 'unrelated']) {
    const page = await html(scenario);
    assert.doesNotMatch(page, /<aside\b|class="pn-card/, scenario + ' must not render a card');
    assert.match(page, /class="pn-footer"/, scenario + ' must preserve directory links');
  }
  for (const scenario of ['valid', 'dark', 'cold-start']) {
    assert.doesNotMatch(await html(scenario), /<script\b|astro-island/);
  }
  const output = await html('valid');
  assert.match(output, /data-pn-cmp="cpl-seller-fees"/);
  assert.match(output, /rel="nofollow"/);
  assert.match(output, /class="pn-projects"/);
  assert.doesNotMatch(output, /<link[^>]*rel="stylesheet"/);
  assert.doesNotMatch(await html('inbox'), /pn-card|pn-footer|pn-projects/);

  const browser = await chromium.launch(process.env.PN_CHROMIUM ? { executablePath: process.env.PN_CHROMIUM } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 900 } });
    for (const scenario of ['valid', 'dark']) {
      await page.goto(pathToFileURL(htmlPath(scenario)).href);
      const card = page.getByRole('complementary', { name: 'See your Etsy fees before you price' });
      const link = card.getByRole('link');
      assert.equal(await link.count(), 1);
      const href = new URL(await link.getAttribute('href'));
      assert.equal(href.searchParams.get('utm_content'), 'tool-after-related.cr-cpl-etsy-a1');
      assert.equal(await link.getAttribute('rel'), 'sponsored');
      assert.equal(await link.getAttribute('target'), null);
      assert.equal(await page.getByRole('navigation', { name: 'Our other free tools' }).getByRole('link').count(), 3);
      const projects = page.getByRole('region', { name: 'Our other projects' });
      assert.equal(await projects.getByRole('link').count(), 3);
      assert.equal(await projects.getByRole('link').first().getAttribute('rel'), null);
      assert.equal(await card.getByRole('heading', { level: scenario === 'dark' ? 3 : 2 }).count(), 1);
      const box = await link.boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
      await page.keyboard.press('Tab');
      assert.equal(await link.evaluate(element => document.activeElement === element), true);
      assert.equal(await link.evaluate(element => getComputedStyle(element).outlineWidth), '2px');
      await page.addScriptTag({ path: axePath });
      const result = await page.evaluate(async () => window.axe.run());
      assert.deepEqual(result.violations.map(item => item.id), [], scenario + ' axe violations');
    }
  } finally {
    await browser.close();
  }
  console.log('Astro ' + version + ': 18 static pages, no network JavaScript, light/dark axe and keyboard checks passed.');
} finally {
  await rm(work, { recursive: true, force: true });
}
