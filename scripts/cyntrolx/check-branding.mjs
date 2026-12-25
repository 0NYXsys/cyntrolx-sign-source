#!/usr/bin/env node
/**
 * Fails when the upstream product name is left in a string a user can see.
 *
 * Scans:
 *   1. every locale catalogue (packages/lib/translations/<locale>/web.po), msgid and msgstr;
 *   2. the built app (apps/remix/build): string literals in JS, and HTML, CSS, JSON,
 *      web manifests, SVG and text files;
 *   3. apps/remix/public (served as is).
 *
 * Build first (`npm run build`), then:
 *   node scripts/cyntrolx/check-branding.mjs            # catalogues + build + public
 *   node scripts/cyntrolx/check-branding.mjs --no-build # catalogues + public only
 *
 * Exit code 1 when anything is found outside the allowlist below. Allowed: identifiers that
 * never render (package scopes, env names, CSS class names, storage and message keys, HTTP
 * header names that are part of the public API) and the licence notice, which must keep the
 * original copyright holder's name.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Set(process.argv.slice(2));

// acorn ships with the toolchain (Vite, Rollup). Its tokenizer yields real string and template
// tokens, so comments and code between two backticks in a bundle are not mistaken for text.
const acorn = (() => {
  try {
    return createRequire(import.meta.url)('acorn');
  } catch {
    return null;
  }
})();

const NAME = /documenso/i;

const ALLOWED = [
  // Package scope, module paths and source-map paths.
  /@documenso\//gi,
  /\/documenso\//gi,
  // Environment variables, globals and camelCase identifiers (isDocumensoCloud, documensoLogoUrl).
  /\b[A-Z_]*DOCUMENSO[A-Z_]*\b/g,
  /__documenso_[a-z_]+__/g,
  /\b[a-z]\w*Documenso\w*\b/g,
  /\bdocumenso[A-Z]\w*\b/g,
  // Tailwind palette key kept for upstream class names, and the recipient branding scope.
  /\b(?:[a-z]+:)*(?:text|bg|border|fill|stroke|ring|from|to|via|outline|decoration|shadow|accent|caret|divide|placeholder)-documenso(?:-\d{2,3})?(?:\/\d+)?\b/gi,
  /\bdocumenso-branded\b/g,
  /\bdocumenso(?:-\d{2,3})?\b(?=["'`,\]}:])/g,
  // Storage, cookie, postMessage and file names that are not shown.
  /\bdocumenso-(?:embed-auth(?::[a-z]+)?|node-id|license|app)\b/g,
  /\.documenso-[a-z-]+(?:\.json)?/g,
  /\bdocumenso_[a-z_]+\b/g,
  // Public API header names (X-Documenso-Secret etc.); renaming them would break integrations.
  /\bX-Documenso-[A-Za-z-]+\b/gi,
  // Placeholder addresses stored in templates; matched by regex in core, never delivered to.
  /\b(?:recipient\.(?:\d+|\$\{\w+\})|direct\.link|deleted-account|serviceaccount)@documenso\.com\b/gi,
  /recipient\\\.\\d\+@documenso\\\.com/gi,
  /@test\.documenso\.com/gi,
  // Internal queue names and enterprise-only identifiers (DKIM selectors).
  /\bdocumenso-jobs\b/g,
  // Whole tokens produced by those identifiers: a reserved team URL and the Redis key prefix
  // ("documenso"), and template-literal pieces around `${...}` ("@documenso.com", "documenso-").
  /^(?:documenso|@documenso\.com|documenso-)$/g,
  /\bdocumenso-(?:\$\{\w+\}|orgid)/g,
  // Licence notice (AGPL-3.0 sections 5 and 13): the original copyright holder stays named.
  /modified version of Documenso\b/g,
  /\bDocumenso, Inc\.?/g,
  /github\.com\/documenso\/documenso/gi,
];

const SKIP_DIRS = new Set(['node_modules', '.cache']);
const TEXT_EXT = new Set(['.html', '.css', '.json', '.webmanifest', '.svg', '.txt', '.xml']);
const JS_EXT = new Set(['.js', '.mjs', '.cjs']);

const findings = [];

const stripAllowed = (text) => ALLOWED.reduce((acc, re) => acc.replace(re, ''), text);

const report = (file, line, text) => {
  findings.push({ file: path.relative(root, file), line, text: text.trim().slice(0, 200) });
};

const walk = (dir, out = []) => {
  if (!fs.existsSync(dir)) {
    return out;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }

    const full = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }

  return out;
};

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

const checkCatalogues = () => {
  const dir = path.join(root, 'packages/lib/translations');

  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'web.po');

    if (!fs.existsSync(file)) {
      continue;
    }

    const lines = fs.readFileSync(file, 'latin1').split('\n');

    lines.forEach((line, index) => {
      // Comments carry source references (`#:`) and extractor notes (`#.`), which never render.
      if (line.startsWith('#') || !/^(msgid|msgstr|")/.test(line)) {
        return;
      }

      if (NAME.test(stripAllowed(line))) {
        report(file, index + 1, line);
      }
    });
  }
};

// Quoted string literals, including template literals without nested backticks.
const STRING_LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

const jsStrings = function* (text) {
  if (acorn) {
    try {
      const tokens = [
        ...acorn.tokenizer(text, {
          ecmaVersion: 'latest',
          sourceType: 'module',
          allowHashBang: true,
          allowReturnOutsideFunction: true,
          allowAwaitOutsideFunction: true,
        }),
      ];

      for (const token of tokens) {
        if ((token.type.label === 'string' || token.type.label === 'template') && typeof token.value === 'string') {
          yield { value: token.value, index: token.start };
        }
      }

      return;
    } catch {
      // Not parseable as a module script; fall back to the literal regex below.
    }
  }

  for (const match of text.matchAll(STRING_LITERAL)) {
    yield { value: match[0], index: match.index };
  }
};

const checkJs = (file) => {
  const text = fs.readFileSync(file, 'utf8');

  if (!NAME.test(text)) {
    return;
  }

  for (const { value, index } of jsStrings(text)) {
    if (NAME.test(value) && NAME.test(stripAllowed(value))) {
      report(file, lineOf(text, index), value);
    }
  }
};

const checkText = (file) => {
  const text = fs.readFileSync(file, 'utf8');

  text.split('\n').forEach((line, index) => {
    if (NAME.test(line) && NAME.test(stripAllowed(line))) {
      report(file, index + 1, line);
    }
  });
};

const checkTree = (dir) => {
  for (const file of walk(dir)) {
    const ext = path.extname(file);

    if (file.endsWith('.map')) {
      continue;
    }

    if (JS_EXT.has(ext)) {
      checkJs(file);
    } else if (TEXT_EXT.has(ext)) {
      checkText(file);
    }
  }
};

checkCatalogues();
checkTree(path.join(root, 'apps/remix/public'));

if (!args.has('--no-build')) {
  const buildDir = path.join(root, 'apps/remix/build');

  if (!fs.existsSync(buildDir)) {
    console.error('check-branding: apps/remix/build not found. Run `npm run build` first, or pass --no-build.');
    process.exit(2);
  }

  checkTree(buildDir);
}

if (findings.length === 0) {
  console.log('check-branding: no upstream product name found in user-visible strings.');
  process.exit(0);
}

const byFile = Map.groupBy(findings, (finding) => finding.file);

for (const [file, items] of byFile) {
  console.log(`\n${file} (${items.length})`);

  for (const item of items.slice(0, 20)) {
    console.log(`  ${item.line}: ${item.text}`);
  }

  if (items.length > 20) {
    console.log(`  ... ${items.length - 20} more`);
  }
}

console.log(`\ncheck-branding: ${findings.length} finding(s) in ${byFile.size} file(s).`);
process.exit(1);
