import { chromium, firefox, webkit } from 'playwright';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RUNS = 7;
const PORT = 3459;

const engines = [
  { name: 'Chromium', launcher: chromium },
  { name: 'Firefox', launcher: firefox },
  { name: 'WebKit', launcher: webkit },
];

function removeAllHas(css) {
  let r = '', i = 0;
  while (i < css.length) {
    if (css.startsWith(':has(', i)) {
      let d = 0, e = i + 4;
      for (; e < css.length; e++) {
        if (css[e] === '(') d++;
        if (css[e] === ')') { d--; if (!d) { e++; break; } }
      }
      i = e; continue;
    }
    r += css[i]; i++;
  }
  return r;
}

function startNextServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn('npx', ['next', 'start', '-p', String(PORT)], {
      cwd: __dirname,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NODE_ENV: 'production' },
    });
    const onData = (d) => {
      if (d.toString().includes('Ready') || d.toString().includes(String(PORT))) resolve(proc);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);
    proc.on('error', reject);
    setTimeout(() => reject(new Error('Server start timeout')), 30000);
  });
}

async function measure(browser, stripHas) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  if (stripHas) {
    await page.route('**/*.css', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        body: removeAllHas(await response.text()),
        headers: { ...response.headers(), 'content-type': 'text/css' },
      });
    });
  }

  // Page load (includes streaming)
  const t0 = Date.now();
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load', timeout: 30000 });
  const loadMs = Date.now() - t0;
  await page.waitForTimeout(300);

  // Interaction benchmark: toggle checkboxes + measure style invalidation
  const interaction = await page.evaluate(() => {
    const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]'));
    const ROUNDS = 10;

    const t0 = performance.now();
    for (let r = 0; r < ROUNDS; r++) {
      checkboxes.forEach(cb => { cb.checked = !cb.checked; });
      document.body.offsetHeight;
    }
    const toggleMs = performance.now() - t0;

    return {
      toggleMs: +toggleMs.toFixed(1),
      checkboxes: checkboxes.length,
      nodes: document.querySelectorAll('*').length,
    };
  });

  await ctx.close();
  return { loadMs, ...interaction };
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function main() {
  if (!fs.existsSync(path.join(__dirname, '.next'))) {
    console.log('Building...');
    const build = spawn('npx', ['next', 'build'], { cwd: __dirname, stdio: 'inherit' });
    await new Promise((res, rej) => build.on('close', c => c === 0 ? res() : rej()));
  }

  console.log('Starting Next.js server...');
  const server = await startNextServer();
  await new Promise(r => setTimeout(r, 1000));

  console.log(`\nTailwind :has() Benchmark (${RUNS} runs, median)`);
  console.log('Page: 10 Suspense boundaries × 20 checkbox cards = 200 cards, streamed');
  console.log('Test: page load (streaming) + post-load checkbox toggle (10 rounds)\n');

  const variants = [
    { name: 'with-has', strip: false },
    { name: 'no-has', strip: true },
  ];
  const results = [];

  for (const eng of engines) {
    console.log(`${eng.name}:`);
    const browser = await eng.launcher.launch({ headless: true });
    for (const v of variants) {
      process.stdout.write(`  ${v.name.padEnd(12)} `);
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        runs.push(await measure(browser, v.strip));
        process.stdout.write('.');
      }
      const med = {
        engine: eng.name, variant: v.name,
        loadMs: median(runs.map(r => r.loadMs)),
        toggleMs: +median(runs.map(r => r.toggleMs)).toFixed(1),
        nodes: median(runs.map(r => r.nodes)),
        checkboxes: runs[0].checkboxes,
      };
      results.push(med);
      process.stdout.write(` load=${med.loadMs}ms toggle=${med.toggleMs}ms\n`);
    }
    await browser.close();
  }
  server.kill('SIGTERM');

  // --- Results ---
  const pad = (s, n) => String(s).padStart(n);

  console.log(`\n${'='.repeat(70)}`);
  console.log('STREAMING PAGE LOAD');
  console.log('='.repeat(70));
  console.log('Engine'.padEnd(12) + pad('with :has()', 14) + pad('without', 12) + pad('overhead', 12) + pad('ratio', 8));
  console.log('-'.repeat(58));
  for (const eng of engines.map(e => e.name)) {
    const wh = results.find(r => r.engine === eng && r.variant === 'with-has');
    const nh = results.find(r => r.engine === eng && r.variant === 'no-has');
    const oh = wh.loadMs - nh.loadMs;
    console.log(eng.padEnd(12) + pad(wh.loadMs+'ms',14) + pad(nh.loadMs+'ms',12) + pad((oh>=0?'+':'')+oh+'ms',12) + pad((wh.loadMs/Math.max(nh.loadMs,1)).toFixed(1)+'x',8));
  }

  console.log(`\n${'='.repeat(70)}`);
  console.log('POST-LOAD INTERACTION: 10 rounds × toggle all checkboxes');
  console.log('='.repeat(70));
  console.log('Engine'.padEnd(12) + pad('with :has()', 14) + pad('without', 12) + pad('overhead', 12) + pad('ratio', 8));
  console.log('-'.repeat(58));
  for (const eng of engines.map(e => e.name)) {
    const wh = results.find(r => r.engine === eng && r.variant === 'with-has');
    const nh = results.find(r => r.engine === eng && r.variant === 'no-has');
    const oh = wh.toggleMs - nh.toggleMs;
    console.log(eng.padEnd(12) + pad(wh.toggleMs+'ms',14) + pad(nh.toggleMs+'ms',12) + pad((oh>=0?'+':'')+oh+'ms',12) + pad((wh.toggleMs/Math.max(nh.toggleMs,0.1)).toFixed(1)+'x',8));
  }

  console.log(`\nPage: ${results[0].checkboxes} cards across 10 Suspense boundaries, ${results[0].nodes} DOM nodes`);
}

main().catch(e => { console.error(e); process.exit(1); });
