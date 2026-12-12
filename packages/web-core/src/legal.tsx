import type { ReactNode } from 'react';
import { hasPlaceholders, parseInline, parseMarkdownLite, type Inline } from '@amigo/shared';
import { BackLink } from './screens';
import { LEGAL } from './legal-content';

export type LegalDoc = keyof typeof LEGAL;

export const LEGAL_TITLE: Record<LegalDoc, string> = {
  privacy: 'Privacy Policy',
  terms: 'Terms of Use',
};

// Links between the two documents point at the apps' own pages.
const HREF: Record<string, string> = {
  'privacy-policy.md': '/privacy',
  'terms-of-use.md': '/terms',
};

function inline(parts: Inline[]): ReactNode[] {
  return parts.map((p, i) => {
    if (p.type === 'bold') return <strong key={i}>{p.text}</strong>;
    if (p.type === 'link')
      return (
        <a key={i} href={HREF[p.href] ?? p.href}>
          {p.text}
        </a>
      );
    if (p.type === 'placeholder')
      return (
        <mark key={i} className="legal-gap">
          {p.text}
        </mark>
      );
    return p.text;
  });
}

const text = (s: string) => inline(parseInline(s));

/** A legal document from docs/legal, shown as a normal page. Public: no sign-in needed to read it. */
export function LegalDocument({ doc }: { doc: LegalDoc }) {
  const md = LEGAL[doc];
  const blocks = parseMarkdownLite(md);
  return (
    <main className="page legal">
      <BackLink href="/">Back</BackLink>
      {hasPlaceholders(md) && (
        <p className="legal-draft" role="note">
          This is a draft that is still being reviewed. Highlighted items still need to be filled
          in.
        </p>
      )}
      {blocks.map((b, i) => {
        if (b.type === 'heading') {
          const H = `h${b.level}` as 'h1' | 'h2' | 'h3';
          return <H key={i}>{text(b.text)}</H>;
        }
        if (b.type === 'paragraph') return <p key={i}>{text(b.text)}</p>;
        if (b.type === 'list')
          return (
            <ul key={i}>
              {b.items.map((it, j) => (
                <li key={j}>{text(it)}</li>
              ))}
            </ul>
          );
        return (
          <div key={i} className="legal-table">
            <table>
              <thead>
                <tr>
                  {b.header.map((h, j) => (
                    <th key={j}>{text(h)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, k) => (
                      <td key={k}>{text(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </main>
  );
}
