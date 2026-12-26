#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countCodeLines } from './lib/code-lines.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const staged = args.includes('--staged');
const baseIndex = args.indexOf('--base');
const filesIndex = args.indexOf('--files');
const explicitFiles = filesIndex >= 0 ? args.slice(filesIndex + 1) : [];
const base = baseIndex >= 0 ? args[baseIndex + 1] : null;

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', ...options });
}

function changedFiles() {
  if (explicitFiles.length > 0) return explicitFiles;
  if (base)
    return git(['diff', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`]).split(/\r?\n/);
  if (staged) return git(['diff', '--cached', '--name-only', '--diff-filter=ACMR']).split(/\r?\n/);
  const tracked = git(['diff', '--name-only', '--diff-filter=ACMR', 'HEAD']).split(/\r?\n/);
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split(/\r?\n/);
  return [...tracked, ...untracked];
}

const sourceExtensions = new Set([
  '.cjs',
  '.css',
  '.html',
  '.js',
  '.jsx',
  '.json',
  '.jsonc',
  '.mjs',
  '.py',
  '.rs',
  '.scss',
  '.sh',
  '.toml',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
]);
const selected = [...new Set(changedFiles().filter(Boolean))].filter((file) =>
  sourceExtensions.has(path.extname(file)),
);
let failed = false;

for (const file of selected) {
  let source;
  if (staged && explicitFiles.length === 0) {
    source = git(['show', `:${file}`]);
  } else {
    source = readFileSync(path.join(root, file), 'utf8');
  }
  const count = countCodeLines(source, path.extname(file));
  if (count > 300) {
    console.error(`ERROR ${file}: ${count} non-empty, non-comment lines (maximum 300).`);
    failed = true;
  } else if (count > 250) {
    console.warn(`WARN  ${file}: ${count} non-empty, non-comment lines (keep below 250).`);
  } else {
    console.log(`OK    ${file}: ${count} non-empty, non-comment lines.`);
  }
}

if (selected.length === 0) console.log('No changed source files to check.');
if (failed) process.exit(1);
