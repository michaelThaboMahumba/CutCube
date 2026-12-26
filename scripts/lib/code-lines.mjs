export function countCodeLines(source, extension) {
  const blockOpen = extension === '.html' ? '<!--' : '/*';
  const blockClose = extension === '.html' ? '-->' : '*/';
  const lineComment = ['.sh', '.py', '.yml', '.yaml', '.toml'].includes(extension) ? '#' : '//';
  let inBlockComment = false;
  let count = 0;

  for (const line of source.split(/\r?\n/)) {
    let value = line.trim();
    while (value.length > 0) {
      if (inBlockComment) {
        const end = value.indexOf(blockClose);
        if (end < 0) break;
        value = value.slice(end + blockClose.length).trim();
        inBlockComment = false;
        continue;
      }
      if (value.startsWith(blockOpen)) {
        const end = value.indexOf(blockClose, blockOpen.length);
        if (end < 0) {
          inBlockComment = true;
          break;
        }
        value = value.slice(end + blockClose.length).trim();
        continue;
      }
      if (value.startsWith(lineComment) || value.startsWith('#!')) break;
      count += 1;
      break;
    }
  }

  return count;
}
