import { unified } from "unified";
import remarkParse from "remark-parse";

type Node = {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};
const parser = unified().use(remarkParse);

/** Source offsets protect code in fences, quotes, lists, indent blocks and inline spans. */
export function normalizeMathDelimiters(source: string): string {
  const protectedRanges: { start: number; end: number }[] = [];
  function visit(node: Node) {
    if (["code", "inlineCode", "html"].includes(node.type) && node.position) {
      const start = node.position.start.offset,
        end = node.position.end.offset;
      if (start !== undefined && end !== undefined)
        protectedRanges.push({ start, end });
      return;
    }
    node.children?.forEach(visit);
  }
  visit(parser.parse(source) as Node);
  protectedRanges.sort((a, b) => a.start - b.start);
  let result = "",
    cursor = 0;
  for (const { start, end } of protectedRanges) {
    if (start < cursor) continue;
    result +=
      normalizeProse(source.slice(cursor, start)) + source.slice(start, end);
    cursor = end;
  }
  return result + normalizeProse(source.slice(cursor));
}
function normalizeProse(source: string): string {
  return alternativeMath(source)
    .split("\n")
    .map((line) => {
      const display = /^ {0,3}\$\$(.+)\$\$\s*$/.exec(line);
      if (display) return `$$\n${display[1]}\n$$`;
      let out = "";
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "!") {
          const image = /^!\[([^\]]*)\]\(([^)\n]+)\)/.exec(line.slice(i));
          if (image && image[2].includes(" ") && !/[<>"']/.test(image[2])) {
            out += `![${image[1]}](${image[2].trim().replaceAll(" ", "%20")})`;
            i += image[0].length - 1;
            continue;
          }
        }
        out += line[i];
      }
      return out;
    })
    .join("\n");
}

function alternativeMath(source: string): string {
  let out = "";
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "\\" && source[i + 1] === "\\") {
      out += "\\\\";
      i++;
      continue;
    }
    if (
      source[i] === "\\" &&
      (source[i + 1] === "(" || source[i + 1] === "[")
    ) {
      const display = source[i + 1] === "[",
        closing = display ? "\\]" : "\\)";
      let end = source.indexOf(closing, i + 2);
      while (end >= 0) {
        let n = 0;
        for (let j = end - 1; j >= 0 && source[j] === "\\"; j--) n++;
        if (n % 2 === 0) break;
        end = source.indexOf(closing, end + 2);
      }
      if (end >= 0) {
        const body = source.slice(i + 2, end);
        if (!body.includes("\n\n") && !body.includes(display ? "\\[" : "\\(")) {
          out += display ? `\n\n$$\n${body}\n$$\n\n` : `$${body}$`;
          i = end + 1;
          continue;
        }
      }
    }
    out += source[i];
  }
  return out;
}
