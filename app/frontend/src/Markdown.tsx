import { isValidElement, memo, useEffect, useState, ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import DOMPurify from "dompurify";
import { api } from "./api";
import { loadMermaid } from "./mermaid";
import { GraphicViewer } from "./GraphicViewer";
import { normalizeMathDelimiters } from "./mathDelimiters";
import "katex/dist/katex.min.css";

let diagramId = 0;
function Mermaid({ code, theme }: { code: string; theme: string }) {
  const [svg, setSvg] = useState(""),
    [error, setError] = useState(""),
    [source, setSource] = useState(false);
  useEffect(() => {
    let alive = true;
    setError("");
    setSvg("");
    loadMermaid()
      .then((m) =>
        m.renderSafe("diagram" + ++diagramId, code, {
          startOnLoad: false,
          securityLevel: "strict",
          htmlLabels: false,
          flowchart: { htmlLabels: false, useMaxWidth: false },
          sequence: { useMaxWidth: false },
          theme: theme === "dark" ? "dark" : "default",
          fontFamily: "Segoe UI, Microsoft YaHei, sans-serif",
          fontSize: 16,
          suppressErrorRendering: true,
        }),
      )
      .then((result) => {
        if (alive)
          setSvg(
            DOMPurify.sanitize(result.svg, {
              USE_PROFILES: { svg: true, svgFilters: true },
              FORBID_TAGS: ["foreignObject", "script"],
              FORBID_ATTR: ["onload", "onclick"],
            }),
          );
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [code, theme]);
  return (
    <figure className="mermaid-block">
      <div className="mermaid-heading">
        <span>Mermaid</span>
        <button onClick={() => setSource(!source)}>
          {source ? "隐藏源码" : "查看源码"}
        </button>
      </div>
      {error ? (
        <div className="diagram-error" role="alert">
          <b>图形渲染失败</b>
          <p>{error}</p>
          <button onClick={() => setSource(true)}>查看原始 Mermaid 代码</button>
        </div>
      ) : svg ? (
        <GraphicViewer embedded label="Mermaid 图形">
          <div className="mermaid" dangerouslySetInnerHTML={{ __html: svg }} />
        </GraphicViewer>
      ) : (
        <p className="muted">正在绘制图形…</p>
      )}
      {source && (
        <CodeBlock language="mermaid" text={code}>
          <code>{code}</code>
        </CodeBlock>
      )}
    </figure>
  );
}
function LocalImage({
  src,
  alt,
  docId,
}: {
  src: string;
  alt?: string;
  docId: number;
}) {
  const [url, setUrl] = useState(""),
    [large, setLarge] = useState(false),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    setUrl("");
    setError("");
    setLoaded(false);
    if (/^https?:\/\//i.test(src)) {
      setUrl(src);
      return;
    }
    api(`/files/resolve?doc_id=${docId}&target=${encodeURIComponent(src)}`)
      .then((r) => {
        if (alive) setUrl(r.url || "");
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [src, docId]);
  return (
    <>
      {url && !error ? (
        <img
          loading="lazy"
          src={url}
          alt={alt}
          data-loaded={loaded || undefined}
          onLoad={() => setLoaded(true)}
          onError={() => setError("图片加载失败")}
          onClick={() => setLarge(true)}
        />
      ) : (
        <span className="image-error" title={error}>
          [图片不可用：{alt || src}]
        </span>
      )}
      {large && (
        <GraphicViewer
          label={alt || "图片预览"}
          onClose={() => setLarge(false)}
        >
          <img src={url} alt={alt} />
        </GraphicViewer>
      )}
    </>
  );
}
function CodeBlock({
  children,
  language,
  text,
}: {
  children: ReactNode;
  language: string;
  text: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <figure className="code-block">
      <figcaption>
        <span>{language || "纯文本"}</span>
        <button
          title="复制代码"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
        >
          {copied ? "已复制" : "复制"}
        </button>
      </figcaption>
      <pre>{children}</pre>
    </figure>
  );
}
export function slug(s: string) {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\-\s]/gu, "")
    .replace(/\s/g, "-");
}
function plain(n: ReactNode): string {
  return Array.isArray(n)
    ? n.map(plain).join("")
    : isValidElement<{ children?: ReactNode }>(n)
      ? plain(n.props.children)
      : typeof n === "string" || typeof n === "number"
        ? String(n)
        : "";
}
function MarkdownView({
  content,
  docId,
  onOpen,
  onNavigateHeading,
  theme = "light",
}: {
  content: string;
  docId: number;
  onOpen: (id: number, fragment?: string) => void;
  onNavigateHeading?: (id: string) => void;
  theme?: string;
}) {
  const seen: Record<string, number> = {};
  function heading(children: ReactNode) {
    const id = slug(plain(children));
    const n = seen[id] || 0;
    seen[id] = n + 1;
    return n ? `${id}-${n}` : id;
  }
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[
        [rehypeKatex, { trust: false, strict: "warn" }],
        [rehypeHighlight, { detect: false, ignoreMissing: true }],
      ]}
      urlTransform={(url) =>
        /^(javascript|vbscript|data|file):/i.test(url) ? "" : url
      }
      components={{
        img: ({ src, alt }) => (
          <LocalImage src={String(src || "")} alt={alt} docId={docId} />
        ),
        a: ({ href, children }) => (
          <a
            href={href || "#"}
            onClick={async (e) => {
              if (!href) return;
              e.preventDefault();
              if (href.startsWith("#")) {
                const id = decodeURIComponent(href.slice(1));
                if (onNavigateHeading) onNavigateHeading(id);
                else
                  document
                    .getElementById(id)
                    ?.scrollIntoView({ behavior: "instant" });
                return;
              }
              if (/^https?:\/\//i.test(href)) {
                window.open(href, "_blank", "noopener,noreferrer");
                return;
              }
              try {
                const r = await api(
                  `/files/resolve?doc_id=${docId}&target=${encodeURIComponent(href)}`,
                );
                if (r.document_id) onOpen(r.document_id, r.fragment);
                else window.open(r.url, "_blank", "noopener,noreferrer");
              } catch (e) {
                alert(String(e));
              }
            }}
          >
            {children}
          </a>
        ),
        h1: ({ children }) => <h1 id={heading(children)}>{children}</h1>,
        h2: ({ children }) => <h2 id={heading(children)}>{children}</h2>,
        h3: ({ children }) => <h3 id={heading(children)}>{children}</h3>,
        h4: ({ children }) => <h4 id={heading(children)}>{children}</h4>,
        h5: ({ children }) => <h5 id={heading(children)}>{children}</h5>,
        h6: ({ children }) => <h6 id={heading(children)}>{children}</h6>,
        table: ({ children }) => (
          <div className="table-scroll" tabIndex={0}>
            <table>{children}</table>
          </div>
        ),
        pre: ({ children }) => {
          const child = isValidElement<{
            className?: string;
            children?: ReactNode;
          }>(children)
            ? children
            : null;
          const language =
            child?.props.className?.match(/language-([^\s]+)/)?.[1] || "";
          if (language === "mermaid") return <>{children}</>;
          return (
            <CodeBlock
              language={language}
              text={plain(child?.props.children || children)}
            >
              {children}
            </CodeBlock>
          );
        },
        code: ({ className, children, node: _node, ...rest }) =>
          className?.split(/\s+/).includes("language-mermaid") ? (
            <Mermaid code={plain(children)} theme={theme} />
          ) : (
            <code className={className} {...rest}>
              {children}
            </code>
          ),
      }}
    >
      {normalizeMathDelimiters(content)}
    </ReactMarkdown>
  );
}
export const Markdown = memo(MarkdownView);
