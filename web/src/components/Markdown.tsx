import type { ReactNode } from "react";

const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)<>]+)/).map((part, i) =>
    part.startsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong>
      : /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="break-all text-volt-ink underline">{part}</a>
        : part.replace(/^_(.+)_$/, "$1"));

const cells = (row: string) =>
  row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\([|\\])/g, "$1"));

/** Subconjunto de Markdown usado nos relatórios e no agente. Gera elementos React, nunca HTML bruto. */
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim());
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {blocks.map((block, i) => {
        const heading = /^(#{1,3})\s+(.+)$/.exec(block.split("\n")[0]);
        if (heading) {
          const Tag = (["h2", "h3", "h4"] as const)[heading[1].length - 1];
          const rest = block.split("\n").slice(1).join("\n");
          return (
            <div key={i} className="grid gap-2">
              <Tag className={heading[1].length === 1 ? "text-2xl font-semibold" : "mt-2 text-lg font-semibold"}>{inline(heading[2])}</Tag>
              {rest && <Markdown text={rest} />}
            </div>
          );
        }
        const lines = block.split("\n");
        if (lines.length > 1 && /^\|[\s|:-]+\|$/.test(lines[1])) {
          return (
            <div key={i} className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr>{cells(lines[0]).map((c, j) => <th key={j} className="border-b border-edge py-1.5 pr-4 font-medium text-dim">{c}</th>)}</tr></thead>
                <tbody>
                  {lines.slice(2).map((l, r) => (
                    <tr key={r}>{cells(l).map((c, j) => <td key={j} className="border-b border-line py-1.5 pr-4 align-top">{inline(c)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (lines.some((l) => /^[-*] /.test(l))) {
          const intro = lines.filter((l) => !/^[-*] /.test(l));
          return (
            <div key={i}>
              {intro.map((l, j) => <p key={j}>{inline(l)}</p>)}
              <ul className="list-disc pl-5">
                {lines.filter((l) => /^[-*] /.test(l)).map((l, j) => <li key={j}>{inline(l.slice(2))}</li>)}
              </ul>
            </div>
          );
        }
        return <p key={i} className="max-w-[75ch] whitespace-pre-wrap">{inline(block)}</p>;
      })}
    </div>
  );
}
