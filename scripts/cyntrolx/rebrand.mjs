#!/usr/bin/env node
/**
 * Mechanical part of the CyntrolX Sign rebrand: replaces the upstream product
 * name in user-visible strings (source and every locale catalogue) with
 * "CyntrolX Sign". Idempotent.
 *
 * Re-run after merging an upstream release, then run
 * `npm run translate:extract` and `node scripts/cyntrolx/check-branding.mjs`:
 *   node scripts/cyntrolx/rebrand.mjs
 *
 * Deliberately left alone: comments, identifiers, package names, env var names,
 * HTTP header names (`X-Documenso-*`), e-mail addresses and URLs. Catalogue
 * msgids are rewritten in step with the source so existing translations keep
 * matching.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PRODUCT = 'CyntrolX Sign';

const SOURCE_DIRS = [
  'apps/remix/app',
  'packages/api',
  'packages/auth',
  'packages/email',
  'packages/lib',
  'packages/trpc',
  'packages/ui',
];
const SOURCE_FILES = ['apps/remix/public/site.webmanifest', 'packages/assets/site.webmanifest', 'docker/start.sh'];
const SOURCE_EXT = new Set(['.ts', '.tsx']);
const SKIP = [/node_modules/, /\.test\.tsx?$/, /packages\/lib\/translations/, /\/generated\//];

// A whole-word product name that is not part of an identifier, header, address or domain.
const NAME = /(?<![\w@./-])Documenso(?![\w-]|\.com|\.so)/g;
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;

const walk = (dir, out = []) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);

    if (SKIP.some((re) => re.test(full))) {
      continue;
    }

    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }

  return out;
};

const rewrite = (file, transform) => {
  const before = fs.readFileSync(file, 'utf8');
  const after = transform(before);

  if (after !== before) {
    fs.writeFileSync(file, after);
    return 1;
  }

  return 0;
};

// Literal strings that reach users or API consumers and point at the upstream project.
const LITERALS = [
  ['https://docs.documenso.com/docs/developers/api/migrate-to-envelopes', 'the Envelope API section of this reference'],
  ['see https://docs.documenso.com/developers/public-api', 'see the API v2 reference'],
  ["'noreply@documenso.com'", "'noreply@cyntrolx.com'"],
];

const replaceLine = (line) =>
  LITERALS.reduce((acc, [from, to]) => acc.split(from).join(to), line.replace(NAME, PRODUCT));

const replaceOutsideComments = (text) =>
  text
    .split('\n')
    .map((line) => (COMMENT_LINE.test(line) ? line : replaceLine(line)))
    .join('\n');

let changed = 0;

for (const dir of SOURCE_DIRS) {
  for (const file of walk(path.join(root, dir))) {
    if (SOURCE_EXT.has(path.extname(file))) {
      changed += rewrite(file, replaceOutsideComments);
    }
  }
}

for (const file of SOURCE_FILES) {
  changed += rewrite(path.join(root, file), (text) => text.replace(NAME, PRODUCT));
}

const translations = path.join(root, 'packages/lib/translations');

// Translations also form compounds ("Documenso-Konto", "Documenso-account").
const COMPOUND = /(?<![\w@./-])Documenso-(?=\p{L})/gu;

const rewriteCatalogue = (text) =>
  text
    .split('\n')
    .map((line) =>
      line.startsWith('#')
        ? line
        : line
            .split('support@documenso.com')
            .join('contact@cyntrolx.com')
            .replace(COMPOUND, `${PRODUCT}-`)
            .replace(NAME, PRODUCT),
    )
    .join('\n');

for (const locale of fs.readdirSync(translations)) {
  const po = path.join(translations, locale, 'web.po');

  if (fs.existsSync(po)) {
    changed += rewrite(po, rewriteCatalogue);
  }
}

console.log(`rebrand: ${changed} file(s) changed`);
