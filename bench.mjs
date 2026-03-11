import { chromium, firefox, webkit } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'out');
const RUNS = 7;
const PORT = 3458;

const engines = [
  { name: 'Chromium', launcher: chromium },
  { name: 'Firefox', launcher: firefox },
  { name: 'WebKit', launcher: webkit },
];

// Remove all :has(...) from CSS (balanced paren aware)
function removeAllHas(css) {
  let r = '', i = 0;
  while (i < css.length) {
    if (css.startsWith(':has(', i)) {
      let d = 0, e = i + 4;
      for (; e < css.length; e++) {
        if (css[e] === '(') d++;
        if (css[e] === ')') { d--; if (!d) { e++; break; } }
      }
      i = e;
      continue;
    }
    r += css[i];
    i++;
  }
  return r;
}

function startServer(cssContent) {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const fp = req.url === '/'
        ? path.join(OUT_DIR, 'index.html')
        : path.join(OUT_DIR, req.url);
      if (!fs.existsSync(fp)) { res.writeHead(404); res.end(); return; }
      const ext = path.extname(fp);
      const types = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'application/javascript',
        '.json': 'application/json',
      };
      res.writeHead(200, {
        'Content-Type': types[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(ext === '.css' ? cssContent : fs.readFileSync(fp));
    });
    server.listen(PORT, () => resolve(server));
  });
}

async function measure(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(300);

  const m = await page.evaluate(() => {
    const checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"]'));
    const ROUNDS = 10;

    // Measure: toggle all checkboxes, force synchronous style recalculation
    const t0 = performance.now();
    for (let r = 0; r < ROUNDS; r++) {
      checkboxes.forEach(cb => { cb.checked = !cb.checked; });
      document.body.offsetHeight; // force style recalc + layout
    }
    const toggleMs = performance.now() - t0;

    // Measure: insert and remove DOM nodes
    const container = document.querySelector('main');
    const t1 = performance.now();
    for (let r = 0; r < ROUNDS; r++) {
      const el = document.createElement('label');
      el.className = 'group block rounded-xl border p-4';
      el.innerHTML = '<input type="checkbox" class="sr-only" checked><div class="flex"><span>New</span></div>';
      container.appendChild(el);
      document.body.offsetHeight;
      container.removeChild(el);
      document.body.offsetHeight;
    }
    const insertMs = performance.now() - t1;

    return {
      toggleMs: +toggleMs.toFixed(1),
      insertMs: +insertMs.toFixed(1),
      checkboxes: checkboxes.length,
      nodes: document.querySelectorAll('*').length,
    };
  });

  await ctx.close();
  return m;
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

async function main() {
  // Check build output exists
  if (!fs.existsSync(OUT_DIR)) {
    console.error('No build output found. Run `npm run build` first.');
    process.exit(1);
  }

  const cssDir = path.join(OUT_DIR, '_next/static/css');
  const cssFile = fs.readdirSync(cssDir).find(f => f.endsWith('.css'));
  if (!cssFile) {
    console.error('No CSS file found in build output.');
    process.exit(1);
  }

  const fullCSS = fs.readFileSync(path.join(cssDir, cssFile), 'utf8');
  const noHasCSS = removeAllHas(fullCSS);
  const hasCount = (fullCSS.match(/:has\(/g) || []).length;

  console.log(`Tailwind :has() Performance Benchmark`);
  console.log(`CSS: ${(fullCSS.length / 1024).toFixed(0)}KB, ${hasCount} :has() selectors`);
  console.log(`Runs: ${RUNS} per variant (median)\n`);

  const variants = [
    { name: 'with-has', css: fullCSS, desc: 'Tailwind CSS with has-[input:checked]' },
    { name: 'no-has', css: noHasCSS, desc: 'Same CSS with :has() removed' },
  ];

  const results = [];

  for (const eng of engines) {
    console.log(`${eng.name}:`);
    const browser = await eng.launcher.launch({ headless: true });

    for (const v of variants) {
      const server = await startServer(v.css);
      process.stdout.write(`  ${v.name.padEnd(12)} `);

      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        runs.push(await measure(browser));
        process.stdout.write('.');
      }
      server.close();

      const med = {
        engine: eng.name,
        variant: v.name,
        toggleMs: +median(runs.map(r => r.toggleMs)).toFixed(1),
        insertMs: +median(runs.map(r => r.insertMs)).toFixed(1),
        nodes: median(runs.map(r => r.nodes)),
        checkboxes: runs[0].checkboxes,
      };
      results.push(med);
      process.stdout.write(` toggle=${med.toggleMs}ms insert=${med.insertMs}ms\n`);
    }
    await browser.close();
  }

  // --- Results ---
  const pad = (s, n) => String(s).padStart(n);

  console.log(`\n${'='.repeat(70)}`);
  console.log('CHECKBOX TOGGLE: 10 rounds x all checkboxes + forced recalc');
  console.log('='.repeat(70));
  console.log('Engine'.padEnd(12) + pad('with :has()', 14) + pad('without', 12) + pad('overhead', 12) + pad('slowdown', 10));
  console.log('-'.repeat(60));

  for (const eng of engines.map(e => e.name)) {
    const wh = results.find(r => r.engine === eng && r.variant === 'with-has');
    const nh = results.find(r => r.engine === eng && r.variant === 'no-has');
    const oh = wh.toggleMs - nh.toggleMs;
    const ratio = (wh.toggleMs / Math.max(nh.toggleMs, 0.1)).toFixed(1);
    console.log(
      eng.padEnd(12) +
      pad(wh.toggleMs + 'ms', 14) +
      pad(nh.toggleMs + 'ms', 12) +
      pad('+' + oh.toFixed(0) + 'ms', 12) +
      pad(ratio + 'x', 10)
    );
  }

  console.log(`\n${'='.repeat(70)}`);
  console.log('DOM INSERT/REMOVE: 10 rounds + forced recalc');
  console.log('='.repeat(70));
  console.log('Engine'.padEnd(12) + pad('with :has()', 14) + pad('without', 12) + pad('overhead', 12) + pad('slowdown', 10));
  console.log('-'.repeat(60));

  for (const eng of engines.map(e => e.name)) {
    const wh = results.find(r => r.engine === eng && r.variant === 'with-has');
    const nh = results.find(r => r.engine === eng && r.variant === 'no-has');
    const oh = wh.insertMs - nh.insertMs;
    const ratio = (wh.insertMs / Math.max(nh.insertMs, 0.1)).toFixed(1);
    console.log(
      eng.padEnd(12) +
      pad(wh.insertMs + 'ms', 14) +
      pad(nh.insertMs + 'ms', 12) +
      pad('+' + oh.toFixed(0) + 'ms', 12) +
      pad(ratio + 'x', 10)
    );
  }

  console.log(`\nPage: ${results[0].checkboxes} checkboxes, ${results[0].nodes} DOM nodes`);
  console.log(`CSS: ${hasCount} :has() selectors from Tailwind v4`);
}

main().catch(console.error);
