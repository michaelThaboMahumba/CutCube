#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { validateCommitMessage } from './lib/commit-prefixes.mjs';

const messageFile = process.argv[2];
if (!messageFile) {
  console.error('Usage: node scripts/check-commit-message.mjs <commit-message-file>');
  process.exit(2);
}

const message = readFileSync(messageFile, 'utf8');
if (!validateCommitMessage(message)) {
  console.error(
    'Invalid commit subject. Use an approved prefix and scope, e.g. fix(export): preserve selected format.',
  );
  process.exit(1);
}
