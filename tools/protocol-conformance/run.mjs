#!/usr/bin/env node
// Usage: node tools/protocol-conformance/run.mjs --url http://localhost:8080 [--header "Authorization: Bearer x"] [--only 1,5,10-12]

import { pathToFileURL } from 'node:url';
import { runKit, tests } from './kit.mjs';

const USAGE = `Usage: node run.mjs --url <base> [options]

  --url <base>        Base URL of the server, without a trailing slash. Required.
  --header "N: V"     Extra request header, such as Authorization. Repeatable.
  --only <list>       Run only these checklist numbers, such as 1,5,10-12.
  --timeout <ms>      Per-request timeout. Default 15000.
  --help              Show this text.
`;

export function parseArgs(argv) {
  const out = { headers: {}, only: undefined, url: undefined, timeoutMs: 15000, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--url') out.url = next();
    else if (a === '--header') {
      const h = next();
      const at = h.indexOf(':');
      if (at < 1) throw new Error(`--header must look like "Name: value", got "${h}"`);
      out.headers[h.slice(0, at).trim()] = h.slice(at + 1).trim();
    } else if (a === '--only') out.only = parseList(next());
    else if (a === '--timeout') out.timeoutMs = Number(next());
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`Unknown option ${a}`);
  }
  return out;
}

function parseList(s) {
  const nums = [];
  for (const part of s.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) throw new Error(`Bad --only list "${s}"`);
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    for (let n = from; n <= to; n++) nums.push(n);
  }
  const known = new Set(tests.map((t) => t.n));
  const unknown = nums.filter((n) => !known.has(n));
  if (unknown.length) throw new Error(`No such checklist number: ${unknown.join(', ')}`);
  return nums;
}

export function formatResult(r) {
  const label = { pass: 'PASS', fail: 'FAIL', skip: 'SKIP' }[r.status];
  const head = `${label}  ${String(r.n).padStart(2, '0')}  ${r.name}`;
  return r.message ? `${head}\n          ${r.message}` : head;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`${e.message}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (!args.url) {
    console.error(`--url is required\n\n${USAGE}`);
    return 2;
  }
  console.log(`Cobalt Grid protocol conformance, ${args.url}\n`);
  const results = await runKit({ url: args.url, headers: args.headers, only: args.only, timeoutMs: args.timeoutMs, onResult: (r) => console.log(formatResult(r)) });
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`\n${count('pass')} passed, ${count('fail')} failed, ${count('skip')} skipped, ${results.length} run`);
  return count('fail') > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => process.exit(code));
}
