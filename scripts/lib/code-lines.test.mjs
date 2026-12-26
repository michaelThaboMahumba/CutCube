import { describe, expect, it } from 'vitest';
import { countCodeLines } from './code-lines.mjs';

describe('changed-file source line counting', () => {
  it('ignores blank lines and standalone line and block comments', () => {
    const source = `
// header
const first = 1;
/* spanning
   comment */
const second = 2; // inline note
`;
    expect(countCodeLines(source, '.ts')).toBe(2);
  });

  it('counts source after a multiline comment closes', () => {
    expect(countCodeLines('/* note\n*/ const value = 1;', '.rs')).toBe(1);
  });

  it('handles hash comments in scripts and configuration files', () => {
    expect(countCodeLines('# heading\nvalue = 1 # inline', '.yaml')).toBe(1);
  });
});
