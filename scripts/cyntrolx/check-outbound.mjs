#!/usr/bin/env node
/**
 * Fails when the built app reaches for a vendor service that CyntrolX Sign removed (see
 * docs/cyntrolx/outbound-connections.md): the Documenso licence server, PostHog product
 * analytics (browser SDK, server client and the `/ingest` proxy) and the Plain support desk.
 * Upstream merges bring these back easily.
 *
 * Scans the string literals of every JS file in apps/remix/build (server and browser bundles;
 * comments are ignored). Build first (`npm run build`), then:
 *   node scripts/cyntrolx/check-outbound.mjs
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const buildDir = path.join(root, 'apps/remix/build');

const acorn = createRequire(import.meta.url)('acorn');

const FORBIDDEN = [
  { name: 'Documenso licence server', pattern: /license\.documenso\.com|INTERNAL_OVERRIDE_LICENSE_SERVER_URL/ },
  { name: 'PostHog Cloud', pattern: /\bi\.posthog\.com/ },
  { name: 'PostHog browser SDK', pattern: /^posthog-js(\/|$)/ },
  { name: 'PostHog /ingest proxy route', pattern: /_redirects\+\/ingest/ },
  { name: 'Plain support desk', pattern: /@team-plain\/|\bplain\.com\b/ },
];

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);

    return entry.isDirectory() ? walk(full) : [full];
  });

const stringTokens = function* (text) {
  const tokens = acorn.tokenizer(text, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
  });

  for (const token of tokens) {
    if ((token.type.label === 'string' || token.type.label === 'template') && typeof token.value === 'string') {
      yield token;
    }
  }
};

if (!fs.existsSync(buildDir)) {
  console.error(`No build at ${path.relative(root, buildDir)}. Run \`npm run build\` first.`);
  process.exit(2);
}

const findings = [];

const files = walk(buildDir).filter((file) => /\.(c|m)?js$/.test(file));

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');

  for (const token of stringTokens(text)) {
    for (const { name, pattern } of FORBIDDEN) {
      if (pattern.test(token.value)) {
        const line = text.slice(0, token.start).split('\n').length;

        findings.push(`${path.relative(root, file)}:${line}  ${name}: ${token.value.trim().slice(0, 120)}`);
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`Found ${findings.length} reference(s) to removed vendor services:\n`);
  console.error(findings.join('\n'));
  process.exit(1);
}

console.log(`No removed vendor service referenced (${files.length} JS files in ${path.relative(root, buildDir)}).`);
