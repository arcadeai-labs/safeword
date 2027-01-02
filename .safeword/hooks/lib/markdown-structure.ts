// Safeword: shared Markdown projection helpers for hook validators.

/** A report may use trailing spaces or blank lines between the same checks. */
export function auditReportLines(content: string): string[] {
  return content
    .split(/\r?\n/u)
    .map(line => line.trimEnd())
    .filter(Boolean);
}

export function stripHtmlComments(content: string): string {
  return content.replaceAll(/<!--[\s\S]*?-->/g, comment => comment.replaceAll(/[^\r\n]/g, ''));
}

export function withoutFencedCode(content: string, preserveHtmlComments = false): string {
  const lines = content.split(/\r?\n/);
  let fence: { kind: '`' | '~'; length: number } | undefined;
  let htmlComment = false;
  const projected = lines
    .map(line => {
      if (fence !== undefined) {
        const closing = new RegExp(`^\\s{0,3}${fence.kind}{${fence.length},}\\s*$`);
        if (closing.test(line)) fence = undefined;
        return '';
      }

      if (htmlComment) {
        if (line.includes('-->')) htmlComment = false;
        return preserveHtmlComments ? line : '';
      }

      const opening = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (!opening) {
        const commentStart = line.indexOf('<!--');
        if (commentStart !== -1 && line.indexOf('-->', commentStart + 4) === -1) {
          htmlComment = true;
          return preserveHtmlComments ? line : line.slice(0, commentStart);
        }
        return line;
      }

      const run = opening[1]!;
      const kind = run[0] as '`' | '~';
      const info = opening[2] ?? '';
      // GFM/CommonMark does not permit backticks in a backtick-fence info string.
      if (kind === '`' && info.includes('`')) return line;
      fence = { kind, length: run.length };
      return '';
    })
    .join('\n');
  return preserveHtmlComments ? projected : stripHtmlComments(projected);
}

// Keep every section after the log intact, even when the log is in the middle.
function splitWorkLog(content: string) {
  const lines = withoutFencedCode(content).split('\n');
  const heading = lines.findIndex(line => /^## Work Log[ \t]*$/u.test(line));
  if (heading === -1) return { before: content, log: '', after: '' };
  const end = lines.findIndex((line, i) => i > heading && /^ {0,3}#{1,2}\s/u.test(line));
  const original = content.split(/\r?\n/u);
  return {
    before: original.slice(0, heading).join('\n').trimEnd(),
    log: original
      .slice(heading + 1, end === -1 ? original.length : end)
      .join('\n')
      .trimEnd(),
    after: end === -1 ? '' : original.slice(end).join('\n'),
  };
}

/** Existing work-log entries and every other section must survive an append. */
export function sameTicketExceptWorkLog(before: string, after: string): boolean {
  if (before === after) return true;
  const log = splitWorkLog(after);
  const previous = splitWorkLog(before);
  return (
    previous.before === log.before &&
    previous.after === log.after &&
    (!previous.log || log.log === previous.log || log.log.startsWith(`${previous.log}\n`))
  );
}

const DELIVERY_CHECKLIST_MARKER = '<!-- safeword:delivery-checklist:v1 -->';
const DELIVERY_CHECKLIST_COLUMNS = 9;
const ORDINARY_PROGRESS_DISPOSITIONS = new Set(['open', 'complete']);

function splitRow(line: string): string[] | undefined {
  if (!line.trimStart().startsWith('|') || !line.trimEnd().endsWith('|')) return undefined;
  const cells: string[] = [];
  let cell = '';
  let escaped = false;
  const body = line.trim().slice(1, -1);
  for (const character of body) {
    if (escaped) {
      cell += character;
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += character;
    }
  }
  if (escaped) cell += '\\';
  cells.push(cell.trim());
  return cells;
}

function unescapedPipeOffsets(line: string): number[] {
  const offsets: number[] = [];
  let escaped = false;
  let index = 0;
  while (index < line.length) {
    const character = line[index];
    if (escaped) {
      escaped = false;
    } else if (character === '\\') {
      escaped = true;
    } else if (character === '|') {
      offsets.push(index);
    }
    index += 1;
  }
  return offsets;
}

function normalizeProgressCells(line: string): string {
  const cells = splitRow(line);
  if (
    cells?.length !== DELIVERY_CHECKLIST_COLUMNS ||
    !ORDINARY_PROGRESS_DISPOSITIONS.has(cells[5] ?? '')
  ) {
    return line;
  }
  const pipes = unescapedPipeOffsets(line);
  if (pipes.length !== DELIVERY_CHECKLIST_COLUMNS + 1) return line;
  const stableEnd = pipes[5];
  const finalPipe = pipes[9];
  if (stableEnd === undefined || finalPipe === undefined) return line;
  return `${line.slice(0, stableEnd + 1)} <progress> | <progress> | <progress> | <progress> ${line.slice(finalPipe)}`;
}

/** Strip HTML comments from the start of a line, carrying an open comment across lines. */
export function consumeLeadingHtmlComments(
  text: string,
  inComment: boolean,
): { readonly rest: string; readonly inComment: boolean } {
  let cursor = text.trim();
  let inside = inComment;
  while (cursor !== '') {
    if (inside) {
      const closeIndex = cursor.indexOf('-->');
      if (closeIndex === -1) return { rest: '', inComment: true };
      inside = false;
      cursor = cursor.slice(closeIndex + 3).trim();
    } else if (cursor.startsWith('<!--')) {
      const closeIndex = cursor.indexOf('-->', 4);
      if (closeIndex === -1) return { rest: '', inComment: true };
      cursor = cursor.slice(closeIndex + 3).trim();
    } else {
      return { rest: cursor, inComment: false };
    }
  }
  return { rest: '', inComment: inside };
}

/** Keep every Execution Plan byte except ordinary contributor progress cells. */
export function executionPlanWithoutProgress(content: string): string {
  const lines = content.split('\n');
  const markerIndex = lines.findIndex(line => line.trim() === DELIVERY_CHECKLIST_MARKER);
  if (markerIndex !== -1) {
    // The parser skips commented-out tables, so the digest must read the same live table.
    let inComment = false;
    const headerIndex = lines.findIndex((line, index) => {
      if (index <= markerIndex) return false;
      const consumed = consumeLeadingHtmlComments(line, inComment);
      inComment = consumed.inComment;
      if (consumed.rest !== line.trim()) return false;
      const cells = splitRow(line);
      return (
        cells?.length === DELIVERY_CHECKLIST_COLUMNS &&
        cells[0] === 'ID' &&
        cells[5] === 'Disposition'
      );
    });
    for (let index = headerIndex + 1; headerIndex !== -1 && index < lines.length; index += 1) {
      const line = lines[index];
      if (line === undefined || splitRow(line)?.length !== DELIVERY_CHECKLIST_COLUMNS) break;
      lines[index] = normalizeProgressCells(line);
    }
  }
  return lines.join('\n');
}

export function hasExecutionPlanDeliveryChecklist(content: string): boolean {
  return content.split('\n').some(line => line.trim() === DELIVERY_CHECKLIST_MARKER);
}
