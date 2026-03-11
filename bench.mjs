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
      for (; e < css.length; e++) { if (css[e]==='(') d++; if (css[e]===')')  { d--; if (!d) { e++; break; } } }
      i = e; continue;
    }
    r += css[i]; i++;
  }
  return r;
}

// Generate :has() selectors that MATCH elements in the page DOM,
// with diverse patterns to prevent browser from batching invalidation
function generateMatchingHas(count) {
  // These all match real elements on the page
  const rules = [];
  const templates = [
    (i) => `label:has(input:checked) { --h${i}: ${i} }`,
    (i) => `label:has(input) { --h${i}: ${i} }`,
    (i) => `.group:has(input:checked) { --h${i}: ${i} }`,
    (i) => `.group:has(input) { --h${i}: ${i} }`,
    (i) => `.group:has(span) { --h${i}: ${i} }`,
    (i) => `.group:has(div) { --h${i}: ${i} }`,
    (i) => `section:has(label) { --h${i}: ${i} }`,
    (i) => `section:has(input) { --h${i}: ${i} }`,
    (i) => `section:has(div) { --h${i}: ${i} }`,
    (i) => `div:has(input) { --h${i}: ${i} }`,
    (i) => `div:has(input:checked) { --h${i}: ${i} }`,
    (i) => `div:has(span) { --h${i}: ${i} }`,
    (i) => `div:has(label) { --h${i}: ${i} }`,
    (i) => `main:has(section) { --h${i}: ${i} }`,
    (i) => `main:has(label) { --h${i}: ${i} }`,
    (i) => `main:has(input) { --h${i}: ${i} }`,
    (i) => `body:has(input:checked) { --h${i}: ${i} }`,
    (i) => `body:has(label) { --h${i}: ${i} }`,
    (i) => `body:has(section) { --h${i}: ${i} }`,
    (i) => `html:has(input) { --h${i}: ${i} }`,
  ];
  for (let i = 0; i < count; i++) {
    rules.push(templates[i % templates.length](i));
  }
  return rules.join('\n');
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
    setTimeout(() => reject(new Error('timeout')), 30000);
  });
}

async function measure(browser, cssTransform) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  if (cssTransform) {
    await page.route('**/*.css', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        body: cssTransform(await response.text()),
        headers: { ...response.headers(), 'content-type': 'text/css' },
      });
    });
  }

  const t0 = Date.now();
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load', timeout: 60000 });
  const wallLoad = Date.now() - t0;
  await page.waitForTimeout(300);

  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    return {
      domInteractive: nav.domInteractive - nav.startTime,
      domComplete: nav.domComplete - nav.startTime,
      nodes: document.querySelectorAll('*').length,
    };
  });

  await ctx.close();
  return { wallLoad, ...m };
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

  const has100 = generateMatchingHas(100);
  const has200 = generateMatchingHas(200);

  const variants = [
    { name: 'no-has', transform: css => removeAllHas(css), desc: 'No :has()' },
    { name: 'tw-9-has', transform: null, desc: 'Tailwind 9 :has()' },
    { name: 'tw+100-has', transform: css => css + '\n' + has100, desc: 'Tailwind + 100 matching :has()' },
    { name: 'tw+200-has', transform: css => css + '\n' + has200, desc: 'Tailwind + 200 matching :has()' },
  ];

  console.log(`200 Suspense boundaries × 2 cards, 1ms apart (200ms server time)`);
  console.log(`${RUNS} runs, median\n`);

  const results = [];

  for (const eng of engines) {
    console.log(`${eng.name}:`);
    const browser = await eng.launcher.launch({ headless: true });
    for (const v of variants) {
      process.stdout.write(`  ${v.name.padEnd(16)} `);
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        runs.push(await measure(browser, v.transform));
        process.stdout.write('.');
      }
      const med = {
        engine: eng.name, variant: v.name,
        wallLoad: median(runs.map(r => r.wallLoad)),
        domInteractive: +median(runs.map(r => r.domInteractive)).toFixed(0),
        domComplete: +median(runs.map(r => r.domComplete)).toFixed(0),
        nodes: median(runs.map(r => r.nodes)),
      };
      results.push(med);
      process.stdout.write(` load=${med.wallLoad}ms DI=${med.domInteractive}ms complete=${med.domComplete}ms nodes=${med.nodes}\n`);
    }
    await browser.close();
  }

  server.kill('SIGTERM');

  const pad = (s, n) => String(s).padStart(n);

  for (const [label, key] of [['Page Load', 'wallLoad'], ['DOM Interactive', 'domInteractive'], ['DOM Complete', 'domComplete']]) {
    console.log(`\n${'='.repeat(80)}`);
    console.log(label);
    console.log('='.repeat(80));
    const h = 'Variant'.padEnd(18) + engines.map(e => e.name.padStart(12)).join('') + 'WK-Cr'.padStart(8);
    console.log(h);
    console.log('-'.repeat(h.length));
    for (const v of variants) {
      const vals = engines.map(e => results.find(r => r.engine === e.name && r.variant === v.name));
      const gap = vals[2][key] - vals[0][key];
      console.log(v.name.padEnd(18) + vals.map(x => pad(x[key]+'ms', 12)).join('') + pad((gap>=0?'+':'')+gap+'ms', 8));
    }
  }

  // :has() overhead
  console.log(`\n${'='.repeat(60)}`);
  console.log(':has() OVERHEAD (vs no-has baseline)');
  console.log('='.repeat(60));
  const noHas = (eng) => results.find(r => r.engine === eng && r.variant === 'no-has');
  for (const v of variants.slice(1)) {
    console.log(`\n  ${v.desc}:`);
    for (const eng of engines.map(e => e.name)) {
      const base = noHas(eng);
      const test = results.find(r => r.engine === eng && r.variant === v.name);
      const oh = test.wallLoad - base.wallLoad;
      console.log(`    ${eng.padEnd(12)} load: ${base.wallLoad}→${test.wallLoad}ms (${oh>=0?'+':''}${oh}ms)`);
    }
  }
}

main().catch(e => { console.error(e); process.exit(1); });
