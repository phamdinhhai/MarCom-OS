'use client';

import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i} style={{ fontWeight: 700, color: '#0f172a' }}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          style={{
            fontFamily: 'var(--font-mono), monospace',
            fontSize: '0.88em',
            background: '#f1f5f9',
            padding: '1px 5px',
            borderRadius: 4,
            color: '#0f172a',
          }}
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('_') && tok.endsWith('_') && tok.length > 2) {
      return <em key={i} style={{ color: '#334155' }}>{tok.slice(1, -1)}</em>;
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

/** Safe, zero-dependency Markdown renderer (headings, lists, tables, bold/italic/code) — prevents raw ### or ** syntax in UI. */
export function MarkdownView({ content, compact = false }: { content: string; compact?: boolean }) {
  const lines = (content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i] ?? '';
    const trimmed = raw.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test((lines[i + 1] ?? '').trim())) {
      const parseRow = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = parseRow(trimmed);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        bodyRows.push(parseRow(lines[i]!));
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} style={{ overflowX: 'auto', margin: compact ? '6px 0' : '8px 0' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: compact ? '0.76rem' : '0.8rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                {headers.map((h, hi) => (
                  <th key={hi} style={{ textAlign: 'left', padding: '5px 8px', fontWeight: 700, color: '#334155' }}>
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((r, ri) => (
                <tr key={ri} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  {headers.map((_, ci) => (
                    <td key={ci} style={{ padding: '5px 8px', color: '#1e293b' }}>
                      {renderInline(r[ci] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Horizontal divider
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} style={{ border: 0, borderTop: '1px solid #e2e8f0', margin: compact ? '6px 0' : '8px 0' }} />);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        qLines.push((lines[i] ?? '').trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          style={{
            margin: compact ? '4px 0' : '6px 0',
            padding: '4px 10px',
            borderLeft: '3px solid #cbd5e1',
            background: '#f8fafc',
            color: '#334155',
            fontSize: '0.94em',
            lineHeight: 1.45,
          }}
        >
          {qLines.map((ql, qi) => (
            <div key={qi}>{renderInline(ql)}</div>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1]!.length;
      const text = hMatch[2]!;
      blocks.push(
        <div
          key={`h-${i}`}
          style={{
            fontWeight: 700,
            color: '#0f172a',
            fontSize: level <= 2 ? '0.94rem' : level === 3 ? '0.87rem' : '0.82rem',
            margin: compact ? '6px 0 3px' : '10px 0 4px',
          }}
        >
          {renderInline(text)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Bullet list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${i}`} style={{ margin: compact ? '3px 0 6px' : '4px 0 8px', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {items.map((it, idx) => (
            <li key={idx} style={{ lineHeight: 1.48, color: '#1e293b' }}>{renderInline(it)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${i}`} style={{ margin: compact ? '3px 0 6px' : '4px 0 8px', paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {items.map((it, idx) => (
            <li key={idx} style={{ lineHeight: 1.48, color: '#1e293b' }}>{renderInline(it)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Ordinary paragraph
    blocks.push(
      <p key={`p-${i}`} style={{ margin: compact ? '3px 0' : '5px 0', lineHeight: 1.5, color: '#1e293b' }}>
        {renderInline(trimmed)}
      </p>,
    );
    i += 1;
  }

  return <div style={{ fontSize: compact ? '0.8rem' : '0.84rem' }}>{blocks}</div>;
}
