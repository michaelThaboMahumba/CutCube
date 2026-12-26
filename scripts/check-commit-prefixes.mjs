#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { validateCommitMessage } from './lib/commit-prefixes.mjs';

const rangeIndex = process.argv.indexOf('--range');
const range = rangeIndex >= 0 ? process.argv[rangeIndex + 1] : 'origin/main...HEAD';
if (!range) {
  console.error('Usage: node scripts/check-commit-prefixes.mjs [--range <base>...<head>]');
  process.exit(2);
}

const messages = execFileSync('git', ['log', '--format=%s', range], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean);
const invalid = messages.filter((message) => !validateCommitMessage(message));
if (invalid.length > 0) {
  console.error('Commit subjects must use the approved prefix(scope): description format:');
  for (const message of invalid) console.error(`  ${message}`);
  process.exit(1);
}

console.log(`Checked ${messages.length} commit subject(s).`);
