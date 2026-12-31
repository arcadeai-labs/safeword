/**
 * Read the active and completed ticket corpus for `safeword doctor` relation
 * checks (`depends_on`, `blocked_on`, and `blocked_on_override`).
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import nodePath from 'node:path';

import { parseTicketIdList } from './ticket-relations.js';

const COMPLETED_DIRNAME = 'completed';
const SKIP_DIRECTORIES = new Set([COMPLETED_DIRNAME, 'tmp']);

export interface TicketEntry {
  id: string;
  folder: string;
  title: string;
  status: string;
  dependsOn: string[];
  blockedOn: string[];
  blockedOnOverride: string | undefined;
}

/** Strip a single layer of matching surrounding quotes. */
function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"')))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/** Parse the leading `--- … ---` frontmatter block into a key→value map. */
function parseFrontmatter(content: string): { fields: Map<string, string>; bodyStart: number } {
  const lines = content.split('\n');
  const fields = new Map<string, string>();
  if (lines[0]?.trim() !== '---') return { fields, bodyStart: 0 };

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (line.trim() === '---') return { fields, bodyStart: index + 1 };
    const match = /^([a-z_][\w-]*):(.*)$/i.exec(line);
    if (match?.[1] !== undefined) fields.set(match[1], stripQuotes((match[2] ?? '').trim()));
  }
  return { fields, bodyStart: 0 };
}

/** First `# H1` heading text in the body, if any. */
function firstHeading(bodyLines: string[]): string | undefined {
  for (const line of bodyLines) {
    if (line.startsWith('# ')) return line.slice(2).trim();
  }
  return undefined;
}

/**
 * Parse a single ticket.md. Returns the entry when it has an `id:`, or a skip
 * reason. Title resolves frontmatter `title` → first H1 → frontmatter `slug` →
 * folder name.
 */
function parseTicket(
  filePath: string,
  folder: string,
): { ok: true; entry: TicketEntry } | { ok: false; reason: string } {
  const content = readFileSync(filePath, 'utf8');
  const { fields, bodyStart } = parseFrontmatter(content);

  const id = fields.get('id');
  if (id === undefined || id.length === 0) {
    return { ok: false, reason: 'missing id: in frontmatter' };
  }

  const bodyLines = content.split('\n').slice(bodyStart);
  const title = fields.get('title') ?? firstHeading(bodyLines) ?? fields.get('slug') ?? folder;
  const status = fields.get('status') ?? '—';

  return {
    ok: true,
    entry: {
      id,
      folder,
      title,
      status,
      dependsOn: parseTicketIdList(fields.get('depends_on')),
      blockedOn: parseTicketIdList(fields.get('blocked_on')),
      blockedOnOverride: fields.get('blocked_on_override'),
    },
  };
}

/** Parse every ticket folder directly under `directory`. */
function readTicketFolders(directory: string): {
  entries: TicketEntry[];
  skipped: { folder: string; reason: string }[];
} {
  if (!existsSync(directory)) return { entries: [], skipped: [] };

  const entries: TicketEntry[] = [];
  const skipped: { folder: string; reason: string }[] = [];

  const folders = readdirSync(directory, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory() && !SKIP_DIRECTORIES.has(dirent.name))
    .map(dirent => dirent.name)
    .toSorted((a, b) => a.localeCompare(b));

  for (const folder of folders) {
    const ticketPath = nodePath.join(directory, folder, 'ticket.md');
    if (!existsSync(ticketPath)) continue;
    const parsed = parseTicket(ticketPath, folder);
    if (parsed.ok) {
      entries.push(parsed.entry);
    } else {
      skipped.push({ folder, reason: parsed.reason });
    }
  }

  return { entries, skipped };
}

/**
 * Read the corpus into active (top-level) and completed (`completed/`) entries,
 * each sorted by id, plus any skipped folders.
 */
export function readTickets(ticketsDirectory: string): {
  active: TicketEntry[];
  completed: TicketEntry[];
  skipped: { folder: string; reason: string }[];
} {
  const active = readTicketFolders(ticketsDirectory);
  const completed = readTicketFolders(nodePath.join(ticketsDirectory, COMPLETED_DIRNAME));

  const byId = (a: TicketEntry, b: TicketEntry) => a.id.localeCompare(b.id);
  return {
    active: active.entries.toSorted(byId),
    completed: completed.entries.toSorted(byId),
    skipped: [...active.skipped, ...completed.skipped],
  };
}
