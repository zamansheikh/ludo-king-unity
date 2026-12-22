'use strict';

// Runs every test file in parallel. Each file starts its own server on its own port,
// so they do not collide. Output is buffered per file and printed in the order below.

const path = require('node:path');
const { spawn } = require('node:child_process');

const FILES = ['engine', 'match', 'rejoin', 'leaderboard', 'quitters', 'online', 'friends'];

function runFile(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    const file = path.join(__dirname, `${name}.test.js`);
    const child = spawn(process.execPath, [file], { cwd: path.resolve(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('exit', (code) => {
      resolve({ name, code, output, seconds: ((Date.now() - started) / 1000).toFixed(1) });
    });
  });
}

async function main() {
  const started = Date.now();
  const results = await Promise.all(FILES.map(runFile));
  for (const r of results) {
    const status = r.code === 0 ? 'PASS' : 'FAIL';
    console.log(`\n===== ${r.name}.test.js: ${status} (exit ${r.code}, ${r.seconds} s) =====`);
    console.log(r.output.trimEnd());
  }
  const failed = results.filter((r) => r.code !== 0).map((r) => `${r.name}.test.js`);
  const total = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\nSummary: ${results.length - failed.length} of ${results.length} files passed in ${total} s`);
  if (failed.length) console.log(`Failing files: ${failed.join(', ')}`);
  process.exitCode = failed.length ? 1 : 0;
}

main();
