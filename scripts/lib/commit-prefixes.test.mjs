import { describe, expect, it } from 'vitest';
import { validateCommitMessage } from './commit-prefixes.mjs';

describe('commit message validation', () => {
  it.each(['feat(editor): add timeline markers', 'security(auth): validate callback state'])(
    'accepts approved scoped subject: %s',
    (subject) => {
      expect(validateCommitMessage(subject)).toBe(true);
    },
  );

  it.each(['test(editor): add tests', 'fix: missing scope', 'feat(editor) missing colon'])(
    'rejects unapproved subject: %s',
    (subject) => {
      expect(validateCommitMessage(subject)).toBe(false);
    },
  );
});
