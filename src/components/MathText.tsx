import React, { useMemo } from 'react';
import katex from 'katex';

interface MathSegment {
  type: 'text' | 'inline-math' | 'display-math';
  value: string;
}

const MATH_TOKEN_RE =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$)/g;

const BARE_LATEX_CMD_RE =
  /(\\(?:frac|dfrac|tfrac|sqrt|sum|prod|int|iint|oint|lim|infty|partial|nabla|cdot|times|pm|mp|approx|neq|leq|geq|equiv|rightarrow|Rightarrow|leftarrow|leftrightarrow|sin|cos|tan|log|ln|exp|theta|alpha|beta|gamma|delta|epsilon|lambda|mu|sigma|omega|phi|psi|pi|Delta|Sigma|Omega|Phi|Psi|hat|bar|vec)(?:\s*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|_[A-Za-z0-9]|\^[A-Za-z0-9]))*)/g;

function normalizeMathSource(raw: string): string {
  return raw
    .trim()
    .replace(/\s\*\s/g, ' \\cdot ')
    .replace(/(\d)\s*\*\s*([A-Za-z\\(])/g, '$1 \\cdot $2');
}

function renderKatexHtml(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(normalizeMathSource(expr), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return expr;
  }
}

function splitMathSegments(input: string): MathSegment[] {
  const segments: MathSegment[] = [];
  let lastIdx = 0;

  for (const match of input.matchAll(MATH_TOKEN_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) {
      segments.push({ type: 'text', value: input.slice(lastIdx, idx) });
    }
    const tok = match[0];
    if (tok.startsWith('$$') && tok.endsWith('$$')) {
      segments.push({ type: 'display-math', value: tok.slice(2, -2) });
    } else if (tok.startsWith('\\[') && tok.endsWith('\\]')) {
      segments.push({ type: 'display-math', value: tok.slice(2, -2) });
    } else if (tok.startsWith('\\(') && tok.endsWith('\\)')) {
      segments.push({ type: 'inline-math', value: tok.slice(2, -2) });
    } else if (tok.startsWith('$') && tok.endsWith('$')) {
      segments.push({ type: 'inline-math', value: tok.slice(1, -1) });
    } else {
      segments.push({ type: 'text', value: tok });
    }
    lastIdx = idx + tok.length;
  }

  if (lastIdx < input.length) {
    segments.push({ type: 'text', value: input.slice(lastIdx) });
  }

  // Fallback pass for bare LaTeX commands inside plain text (e.g. \frac{a}{b}, \alpha)
  const refined: MathSegment[] = [];
  for (const seg of segments) {
    if (seg.type !== 'text' || !seg.value.includes('\\')) {
      refined.push(seg);
      continue;
    }
    let pos = 0;
    for (const m of seg.value.matchAll(BARE_LATEX_CMD_RE)) {
      const mIdx = m.index ?? 0;
      if (mIdx > pos) refined.push({ type: 'text', value: seg.value.slice(pos, mIdx) });
      refined.push({ type: 'inline-math', value: m[0] });
      pos = mIdx + m[0].length;
    }
    if (pos < seg.value.length) refined.push({ type: 'text', value: seg.value.slice(pos) });
  }
  return refined;
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*\n]+?\*\*|`[^`\n]+?`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[#0D1520]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="px-1 py-0.5 rounded bg-[#F1F5F9] font-mono text-[0.9em] text-[#0D1520]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export const MathText: React.FC<{
  text: string;
  className?: string;
  formulaBlock?: boolean;
}> = ({ text, className = '', formulaBlock = false }) => {
  const rendered = useMemo(() => {
    if (!text) return null;

    if (formulaBlock) {
      let cleaned = text.trim();
      if (
        (cleaned.startsWith('$$') && cleaned.endsWith('$$')) ||
        (cleaned.startsWith('\\[') && cleaned.endsWith('\\]')) ||
        (cleaned.startsWith('\\(') && cleaned.endsWith('\\)'))
      ) {
        cleaned = cleaned.slice(2, -2).trim();
      } else if (cleaned.startsWith('$') && cleaned.endsWith('$')) {
        cleaned = cleaned.slice(1, -1).trim();
      }

      // Render as centered KaTeX display formula whenever it looks like an equation or LaTeX expression
      const looksLikeFormula =
        cleaned.includes('\\') ||
        cleaned.includes('=') ||
        cleaned.includes('^') ||
        cleaned.includes('_') ||
        /[α-ωΑ-Ω∫∑√π∞]/.test(cleaned);
      if (looksLikeFormula) {
        const html = renderKatexHtml(cleaned, true);
        return (
          <span
            className="katex-formula-block block overflow-x-auto py-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
    }

    const segments = splitMathSegments(text);
    return segments.map((seg, idx) => {
      if (seg.type === 'display-math') {
        const html = renderKatexHtml(seg.value, true);
        return (
          <span
            key={idx}
            className="block my-2 overflow-x-auto text-center"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
      if (seg.type === 'inline-math') {
        const html = renderKatexHtml(seg.value, false);
        return (
          <span
            key={idx}
            className="inline-block align-baseline mx-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
      return <React.Fragment key={idx}>{renderInlineMarkdown(seg.value)}</React.Fragment>;
    });
  }, [text, formulaBlock]);

  return <span className={className}>{rendered}</span>;
};
