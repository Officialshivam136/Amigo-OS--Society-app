import { describe, expect, it } from 'vitest';
import { hasPlaceholders, parseInline, parseMarkdownLite } from './markdown-lite';

describe('parseInline', () => {
  it('splits bold, links and fill-in placeholders from plain text', () => {
    expect(
      parseInline('Call **112** or read the [Privacy Policy](privacy-policy.md) on [DATE].'),
    ).toEqual([
      { type: 'text', text: 'Call ' },
      { type: 'bold', text: '112' },
      { type: 'text', text: ' or read the ' },
      { type: 'link', text: 'Privacy Policy', href: 'privacy-policy.md' },
      { type: 'text', text: ' on ' },
      { type: 'placeholder', text: '[DATE]' },
      { type: 'text', text: '.' },
    ]);
  });

  it('keeps square brackets that are not placeholders as text', () => {
    expect(parseInline('see [1] and [note]')).toEqual([
      { type: 'text', text: 'see [1] and [note]' },
    ]);
  });
});

describe('parseMarkdownLite', () => {
  it('reads headings, paragraphs that wrap over lines, and bullet lists with wrapped items', () => {
    const md = [
      '# Title',
      '',
      'First line',
      'second line.',
      '',
      '## 1. Part',
      '',
      '- one',
      '  continued',
      '- two',
    ].join('\n');
    expect(parseMarkdownLite(md)).toEqual([
      { type: 'heading', level: 1, text: 'Title' },
      { type: 'paragraph', text: 'First line second line.' },
      { type: 'heading', level: 2, text: '1. Part' },
      { type: 'list', items: ['one continued', 'two'] },
    ]);
  });

  it('reads a table with its header row', () => {
    const md = ['| What | Why |', '|---|---|', '| **Mobile** | To sign in |'].join('\n');
    expect(parseMarkdownLite(md)).toEqual([
      { type: 'table', header: ['What', 'Why'], rows: [['**Mobile**', 'To sign in']] },
    ]);
  });
});

describe('hasPlaceholders', () => {
  it('is true only while a fill-in remains', () => {
    expect(hasPlaceholders('Contact [CONTACT EMAIL] today')).toBe(true);
    expect(hasPlaceholders('Contact us at hello@example.com, see [Terms](terms-of-use.md)')).toBe(
      false,
    );
  });
});
