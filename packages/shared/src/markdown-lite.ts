/**
 * A very small Markdown reader, only for the legal pages (headings, paragraphs, bullet lists, tables, **bold**,
 * [links](url) and `[FILL IN]` placeholders). The legal text lives in docs/legal as Markdown so that a lawyer can read
 * and edit it; this turns it into blocks the apps can render without a Markdown library.
 */
export type Inline =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'link'; text: string; href: string }
  | { type: 'placeholder'; text: string };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'table'; header: string[]; rows: string[][] };

// A placeholder starts with two capital letters, such as [DATE] or [CONTACT EMAIL].
const PLACEHOLDER = /\[[A-Z]{2,}[^\]]*\]/;

export function hasPlaceholders(md: string): boolean {
  return PLACEHOLDER.test(md);
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(\[[A-Z]{2,}[^\]]*\])/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) });
    if (m[1] !== undefined) out.push({ type: 'bold', text: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'link', text: m[2], href: m[3] ?? '' });
    else out.push({ type: 'placeholder', text: m[4] ?? '' });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function parseMarkdownLite(md: string): Block[] {
  const blocks: Block[] = [];
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  let list: string[] | null = null;
  let table: string[] | null = null;

  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', text: para.join(' ') });
    if (list) blocks.push({ type: 'list', items: list });
    if (table) {
      const [head, , ...body] = table;
      blocks.push({ type: 'table', header: cells(head ?? ''), rows: body.map(cells) });
    }
    para = [];
    list = null;
    table = null;
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (!line.trim()) {
      flush();
    } else if (heading) {
      flush();
      blocks.push({ type: 'heading', level: heading[1]!.length as 1 | 2 | 3, text: heading[2]! });
    } else if (line.startsWith('|')) {
      if (!table) {
        flush();
        table = [];
      }
      table.push(line);
    } else if (/^[-*]\s+/.test(line)) {
      if (!list) {
        flush();
        list = [];
      }
      list.push(line.replace(/^[-*]\s+/, ''));
    } else if (list && /^\s+\S/.test(raw)) {
      list[list.length - 1] += ' ' + line.trim();
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return blocks;
}
