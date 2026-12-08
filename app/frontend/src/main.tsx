import { ReaderToolbar } from "./ReaderToolbar";
import { useReadingChrome } from "./useReadingChrome";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  Search,
  RefreshCw,
  Settings as SettingsIcon,
  Sun,
  Moon,
  Folder,
  ChevronRight,
  Star,
  Files,
  Clock,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  Tags,
  List,
  Table2,
  Check,
} from "lucide-react";
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { api } from "./api";
import { Markdown } from "./Markdown";
import { Metadata, Modal, Settings, TaxonomyManager } from "./Dialogs";
import { Doc, Item, Taxonomy } from "./types";
import "./styles.css";
import "./reading.css";

const blankTax: Taxonomy = { categories: [], tags: [], types: [] };
function pref<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem("km-" + name) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
function Highlight({ text, q }: { text: string; q: string }) {
  const terms = q.split(/\s+/).filter(Boolean);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(
    "(" +
      terms.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") +
      ")",
    "ig",
  );
  return (
    <>
      {text
        .split(re)
        .map((s, i) =>
          terms.some((t) => t.toLowerCase() === s.toLowerCase()) ? (
            <mark key={i}>{s}</mark>
          ) : (
            s
          ),
        )}
    </>
  );
}
function CategoryTree({
  items,
  parent = null,
  onSelect,
  selected,
}: {
  items: Item[];
  parent?: number | null;
  onSelect: (x: Item) => void;
  selected: number;
}) {
  return (
    <>
      {items
        .filter((x) => (x.parent_id || null) === parent)
        .map((x) => (
          <div key={x.id}>
            <button
              className={"tree-row " + (selected === x.id ? "active" : "")}
              onClick={() => onSelect(x)}
            >
              <Folder size={15} />
              <span>{x.name}</span>
              <small>{x.count || 0}</small>
            </button>
            {items.some((c) => c.parent_id === x.id) && (
              <details className="nested" open>
                <summary>子分类</summary>
                <CategoryTree
                  items={items}
                  parent={x.id}
                  selected={selected}
                  onSelect={onSelect}
                />
              </details>
            )}
          </div>
        ))}
    </>
  );
}
type TreeNode = {
  children: Record<string, TreeNode>;
  id?: number;
  path: string;
};
function SourceTree({
  rows,
  onFolder,
  onOpen,
}: {
  rows: any[];
  onFolder: (s: string, p: string) => void;
  onOpen: (id: number) => void;
}) {
  const roots: Record<string, TreeNode> = {};
  for (const name of ["Intern", "FYP", "program"])
    roots[name] = { children: {}, path: "" };
  for (const r of rows) {
    const parts = r.path.split("/");
    let node = roots[r.source];
    if (!node) continue;
    node.path = parts[0];
    for (let i = 1; i < parts.length; i++) {
      node.children[parts[i]] ??= {
        children: {},
        path: parts.slice(0, i + 1).join("/"),
      };
      node = node.children[parts[i]];
    }
    node.id = r.id;
  }
  const render = (node: TreeNode, name: string, source: string) =>
    node.id ? (
      <button
        className="tree-file"
        key={node.path}
        title={name}
        onClick={() => onOpen(node.id!)}
      >
        {name}
      </button>
    ) : (
      <details key={node.path || name}>
        <summary>
          <Folder size={14} />
          <span
            onClick={(e) => {
              e.preventDefault();
              onFolder(source, node.path);
            }}
          >
            {name}
          </span>
        </summary>
        <div className="nested">
          {Object.entries(node.children).map(([n, c]) => render(c, n, source))}
        </div>
      </details>
    );
  return <>{Object.entries(roots).map(([n, c]) => render(c, n, n))}</>;
}

function App() {
  const [tax, setTax] = useState<Taxonomy>(blankTax),
    [stats, setStats] = useState<any>({}),
    [tree, setTree] = useState<any[]>([]),
    [docs, setDocs] = useState<Doc[]>([]),
    [total, setTotal] = useState(0),
    [doc, setDoc] = useState<Doc | null>(null);
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [view, setView] = useState("all"),
    [source, setSource] = useState(""),
    [category, setCategory] = useState(0),
    [tag, setTag] = useState(0),
    [folder, setFolder] = useState(""),
    [sort, setSort] = useState("mtime"),
    [title, setTitle] = useState("所有文件"),
    [page, setPage] = useState(0);
  const [theme, setTheme] = useState(() => pref("theme", "light")),
    [font, setFont] = useState(() => pref("font", 16)),
    [left, setLeft] = useState(() => pref("left", 238)),
    [middle, setMiddle] = useState(() => pref("middle", 390)),
    [showLeft, setShowLeft] = useState(true),
    [showMiddle, setShowMiddle] = useState(true),
    [full, setFull] = useState(false),
    [table, setTable] = useState(false),
    [toc, setToc] = useState(false);
  const [modal, setModal] = useState(""),
    [metadataDoc, setMetadataDoc] = useState<Doc | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [context, setContext] = useState<{ x: number; y: number; doc: Doc } | null>(
      null,
    );
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(""),
    [saving, setSaving] = useState(false),
    [editBackups, setEditBackups] = useState<string[]>([]);
  const reader = useRef<HTMLDivElement>(null),
    current = useRef<Doc | null>(null),
    positionRef = useRef(0),
    scrollSave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    requestSeq = useRef(0);
  const dirty = editing && draft !== (doc?.content || "");
  const [autoHide, setAutoHide] = useState(() => pref("auto-hide", true));
  const [readingWidth, setReadingWidth] = useState(() =>
    pref("reading-width", 960),
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const restoreCleanup = useRef<() => void>(() => {});
  const {
    hidden: chromeHidden,
    reveal: revealChrome,
    hold: holdChrome,
    activeHeading,
  } = useReadingChrome(reader, {
    enabled: autoHide,
    blocked: editing || !!q || !!modal || !!metadataDoc || menuOpen,
    documentId: doc?.id,
  });
  useEffect(() => {
    localStorage.setItem("km-auto-hide", JSON.stringify(autoHide));
    localStorage.setItem("km-reading-width", JSON.stringify(readingWidth));
  }, [autoHide, readingWidth]);
  function toggleFull() {
    revealChrome();
    const el = reader.current;
    const anchor = el
      ? Array.from(
          el.querySelectorAll<HTMLElement>(
            ".markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body p,.markdown-body li,.markdown-body pre",
          ),
        ).find(
          (n) =>
            n.getBoundingClientRect().bottom >
            el.getBoundingClientRect().top + 24,
        )
      : undefined;
    const offset =
      anchor && el
        ? anchor.getBoundingClientRect().top - el.getBoundingClientRect().top
        : 0;
    setFull((v) => !v);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (anchor?.isConnected && el)
          el.scrollTop +=
            anchor.getBoundingClientRect().top -
            el.getBoundingClientRect().top -
            offset;
      }),
    );
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        full &&
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !document.querySelector(".graphic-fullscreen")
      )
        toggleFull();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full]);
  const [headings, setHeadings] = useState<
    { id: string; text: string; level: number }[]
  >([]);
  useEffect(() => {
    if (!toc) return;
    const frame = requestAnimationFrame(() => {
      setHeadings(
        Array.from(
          reader.current?.querySelectorAll(
            ".markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4,.markdown-body h5,.markdown-body h6",
          ) || [],
        ).map((el) => ({
          id: el.id,
          text: el.textContent || "",
          level: Number(el.tagName.slice(1)),
        })),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [toc, doc?.id, doc?.content, editing, draft]);
  const openRef = useRef(open);
  const jumpHeading = useCallback(
    (id: string) => {
      restoreCleanup.current();
      holdChrome();
      requestAnimationFrame(() =>
        document
          .getElementById(id)
          ?.scrollIntoView({ behavior: "instant", block: "start" }),
      );
    },
    [holdChrome],
  );
  openRef.current = open;
  const openFromMarkdown = useCallback(
    (id: number, fragment?: string) => openRef.current(id, fragment),
    [],
  );
  const message = useCallback((s: string) => {
    setNotice(s);
    setTimeout(() => setNotice(""), 7000);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("km-theme", JSON.stringify(theme));
  }, [theme]);
  useEffect(() => {
    for (const [k, v] of [
      ["font", font],
      ["left", left],
      ["middle", middle],
    ])
      localStorage.setItem("km-" + k, JSON.stringify(v));
  }, [font, left, middle]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(q);
      setPage(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [q]);
  const loadMeta = useCallback(async () => {
    const [t, s, tr] = await Promise.all([
      api("/taxonomy"),
      api("/stats"),
      api("/tree"),
    ]);
    setTax(t);
    setStats(s);
    setTree(tr);
  }, []);
  const loadDocs = useCallback(async () => {
    const p = new URLSearchParams({
      q: search,
      source,
      category: String(category),
      tag: String(tag),
      sort,
      folder,
      offset: String(page * 150),
      limit: "150",
    });
    if (view === "included") p.set("status", "included");
    else if (view !== "all") p.set("view", view);
    const seq = ++requestSeq.current;
    const r = await api("/documents?" + p);
    if (seq === requestSeq.current) {
      setDocs(r.items);
      setTotal(r.total);
    }
  }, [search, source, category, tag, sort, folder, page, view]);
  useEffect(() => {
    loadMeta().catch((e) => message(String(e)));
  }, [loadMeta, message]);
  useEffect(() => {
    loadDocs().catch((e) => message(String(e)));
  }, [loadDocs, message]);
  useEffect(() => {
    const timer = setInterval(() => {
      loadMeta().catch(() => {});
      loadDocs().catch(() => {});
    }, 12000);
    return () => clearInterval(timer);
  }, [loadMeta, loadDocs]);
  useEffect(() => {
    const handle = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handle);
    return () => window.removeEventListener("beforeunload", handle);
  }, [dirty]);
  async function flush() {
    if (current.current) {
      clearTimeout(scrollSave.current);
      await api("/reading/" + current.current.id, "PUT", {
        position: positionRef.current,
      });
    }
  }
  useEffect(() => {
    const leave = () => {
      if (current.current)
        fetch("/api/reading/" + current.current.id, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ position: positionRef.current }),
          keepalive: true,
        });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
    };
  }, []);
  async function open(id: number, fragment?: string) {
    if (dirty && !confirm("有未保存的编辑内容，确认放弃并打开其他文档？"))
      return;
    try {
      restoreCleanup.current();
      revealChrome();
      await flush();
      const d = await api<Doc>("/documents/" + id);
      setDoc(d);
      current.current = d;
      setDraft(d.content || "");
      setEditing(false);
      positionRef.current = d.position;
      await api("/reading/" + id, "PUT", {
        position: d.position,
        opened: true,
      });
      requestAnimationFrame(() => {
        const el = reader.current;
        if (!el || current.current?.id !== id) return;
        let active = true;
        const apply = () => {
          if (!active || current.current?.id !== id) return;
          if (fragment)
            document
              .getElementById(decodeURIComponent(fragment))
              ?.scrollIntoView();
          else
            el.scrollTop =
              Math.max(0, el.scrollHeight - el.clientHeight) * d.position;
        };
        const observer = new ResizeObserver(apply);
        const content = el.querySelector(".reader-content");
        if (content) observer.observe(content);
        const stop = () => {
          active = false;
          observer.disconnect();
          el.removeEventListener("wheel", stop);
          el.removeEventListener("pointerdown", stop);
          el.removeEventListener("touchstart", stop);
          window.removeEventListener("keydown", stop);
        };
        el.addEventListener("wheel", stop, { passive: true });
        el.addEventListener("pointerdown", stop);
        el.addEventListener("touchstart", stop, { passive: true });
        window.addEventListener("keydown", stop);
        restoreCleanup.current = stop;
        apply();
        setTimeout(stop, 2500);
      });
    } catch (e) {
      message(String(e));
    }
  }
  async function refresh() {
    await Promise.all([loadDocs(), loadMeta()]);
    if (current.current) {
      const d = await api<Doc>("/documents/" + current.current.id);
      setDoc(d);
      current.current = d;
      if (!editing) setDraft(d.content || "");
    }
  }
  async function patch(id: number, values: object) {
    try {
      await api("/documents/" + id, "PATCH", values);
      await refresh();
    } catch (e) {
      message(String(e));
    }
  }
  function nav(v: string, label: string) {
    setView(v);
    setTitle(label);
    setSource("");
    setCategory(0);
    setTag(0);
    setFolder("");
    setPage(0);
    if (v === "recent") setSort("read");
  }
  function resize(which: "left" | "middle", e: React.PointerEvent) {
    const start = e.clientX,
      old = which === "left" ? left : middle;
    const move = (ev: PointerEvent) => {
      const val = Math.min(
        which === "left" ? 420 : 700,
        Math.max(which === "left" ? 180 : 280, old + ev.clientX - start),
      );
      (which === "left" ? setLeft : setMiddle)(val);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener(
      "pointerup",
      () => document.removeEventListener("pointermove", move),
      { once: true },
    );
  }
  async function scan() {
    setBusy(true);
    try {
      const r = await api("/scan", "POST");
      message(
        `扫描完成：${r.total} 篇 Markdown${r.errors.length ? "；" + r.errors.join("；") : ""}`,
      );
      await refresh();
    } catch (e) {
      message(String(e));
    } finally {
      setBusy(false);
    }
  }
  const savePosition = () => {
    const el = reader.current;
    if (!el) return;
    const value =
      el.scrollHeight <= el.clientHeight
        ? 1
        : Math.min(1, el.scrollTop / (el.scrollHeight - el.clientHeight));
    positionRef.current = value;
    clearTimeout(scrollSave.current);
    scrollSave.current = setTimeout(() => flush().catch(() => {}), 1000);
  };
  const navigation = [
    ["all", "所有文件", Files],
    ["included", "已收录", Check],
    ["favorites", "我的收藏", Star],
    ["recent", "最近阅读", Clock],
  ] as const;
  return (
    <div
      className={
        "app" +
        (chromeHidden && !full ? " chrome-hidden" : "") +
        (full ? " is-fullscreen" : "")
      }
      onClick={() => context && setContext(null)}
    >
      {chromeHidden && !full && (
        <>
          <div className="toolbar-reveal-edge" onPointerEnter={revealChrome} />
          <button
            className="toolbar-reveal"
            title="显示工具栏"
            onClick={revealChrome}
          >
            展开工具栏 ↓
          </button>
        </>
      )}
      <header
        className="topbar"
        aria-hidden={chromeHidden || full}
        inert={chromeHidden || full}
      >
        <div className="brand">KnowledgeManager</div>
        <div className="global-search">
          <Search size={18} />
          <input
            aria-label="全局搜索"
            placeholder="搜索标题、正文、路径、分类或标签…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <kbd>本地全文检索</kbd>
          {q && <button onClick={() => setQ("")}>×</button>}
        </div>
        <button onClick={scan} disabled={busy} title="扫描来源">
          <RefreshCw size={16} className={busy ? "spin" : ""} />
          <span>{busy ? "扫描中" : "扫描"}</span>
        </button>
        <button onClick={() => setModal("settings")} title="系统设置">
          <SettingsIcon size={18} />
        </button>
        <button
          title="切换主题"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </header>
      <main className="workspace">
        {!full && showLeft && (
          <>
            <aside className="sidebar" style={{ width: left }}>
              <div className="side-heading">
                工作空间{" "}
                <button title="折叠导航" onClick={() => setShowLeft(false)}>
                  <PanelLeftClose size={16} />
                </button>
              </div>
              <nav>
                {navigation.map(([v, label, Icon]) => (
                  <button
                    key={v}
                    className={
                      "nav-item " +
                      (view === v && !source && !category && !tag
                        ? "active"
                        : "")
                    }
                    onClick={() => nav(v, label)}
                  >
                    <Icon size={17} />
                    <span>{label}</span>
                    {["all", "included"].includes(v) && (
                      <small>
                        {v === "all" ? stats.total || 0 : stats[v] || 0}
                      </small>
                    )}
                  </button>
                ))}
              </nav>
              <div className="side-heading">
                知识分类{" "}
                <button
                  title="管理分类与标签"
                  onClick={() => setModal("taxonomy")}
                >
                  <Plus size={16} />
                </button>
              </div>
              <CategoryTree
                items={tax.categories}
                selected={category}
                onSelect={(x) => {
                  nav("all", x.name);
                  setCategory(x.id);
                }}
              />
              <div className="side-heading">
                项目来源 <Folder size={14} />
              </div>
              <div className="source-tree">
                <SourceTree
                  rows={tree}
                  onFolder={(s, p) => {
                    nav("all", s + " / " + p.split("/").slice(1).join("/"));
                    setSource(s);
                    setFolder(p);
                  }}
                  onOpen={open}
                />
              </div>
              <div className="side-heading">
                标签{" "}
                <button onClick={() => setModal("taxonomy")} title="管理标签">
                  <Tags size={15} />
                </button>
              </div>
              <div className="tag-cloud">
                {tax.tags.map((t) => (
                  <button
                    className={tag === t.id ? "active" : ""}
                    key={t.id}
                    onClick={() => {
                      nav("all", "# " + t.name);
                      setTag(t.id);
                    }}
                  >
                    #{t.name}
                  </button>
                ))}
                {!tax.tags.length && (
                  <small className="muted">为知识添加一些标签</small>
                )}
              </div>
            </aside>
            <div className="resizer" onPointerDown={(e) => resize("left", e)} />
          </>
        )}
        {!full && showMiddle && (
          <>
            <section
              className={"document-pane " + (table ? "table-mode" : "")}
              style={{ width: middle }}
            >
              <div className="list-heading">
                <div>
                  <h1>
                    {search ? "搜索结果" : title}
                    <small>{total}</small>
                  </h1>
                </div>
                <div className="inline">
                  <select
                    aria-label="文档排序"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value);
                      setPage(0);
                    }}
                  >
                    <option value="mtime">最近修改</option>
                    <option value="name">名称</option>
                    <option value="read">最近访问</option>
                  </select>
                  <button
                    title="列表视图"
                    className={!table ? "active" : ""}
                    onClick={() => setTable(false)}
                  >
                    <List size={17} />
                  </button>
                  <button
                    title="表格视图"
                    className={table ? "active" : ""}
                    onClick={() => setTable(true)}
                  >
                    <Table2 size={17} />
                  </button>
                  <button
                    title="折叠文档列表"
                    onClick={() => setShowMiddle(false)}
                  >
                    <PanelRightClose size={17} />
                  </button>
                </div>
              </div>
              <div className="document-scroll">
                {table ? (
                  <table className="doc-table">
                    <thead>
                      <tr>
                        {["文档", "来源", "修改时间 / 大小", ""].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {docs.map((d) => (
                        <tr
                          className={doc?.id === d.id ? "selected" : ""}
                          key={d.id}
                          onClick={() => open(d.id)}
                          onDoubleClick={() => open(d.id)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContext({ x: e.clientX, y: e.clientY, doc: d });
                          }}
                        >
                          <td>
                            <b>
                              <Highlight text={d.title} q={search} />
                            </b>
                            <small title={d.path}>
                              <Highlight text={d.filename} q={search} />
                            </small>
                          </td>
                          <td>{d.source}</td>
                          <td>
                            {new Date(d.mtime * 1000).toLocaleDateString(
                              "zh-CN",
                            )}
                            <small>{(d.size / 1024).toFixed(1)} KB</small>
                          </td>
                          <td>
                            <div className="inline">
                              {d.status === "included" && (
                                <Check
                                  size={14}
                                  className="collection-check"
                                  aria-label="已收录"
                                />
                              )}
                              <button
                                title="收藏文档"
                                className={
                                  "favorite " + (d.favorite ? "on" : "")
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  patch(d.id, { favorite: !d.favorite });
                                }}
                              >
                                <Star
                                  size={14}
                                  fill={d.favorite ? "currentColor" : "none"}
                                />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  docs.map((d) => (
                    <article
                      key={d.id}
                      tabIndex={0}
                      aria-label={d.title}
                      className={
                        "doc-card " + (doc?.id === d.id ? "selected" : "")
                      }
                      onClick={() => open(d.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") open(d.id);
                      }}
                      onDoubleClick={() => open(d.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContext({ x: e.clientX, y: e.clientY, doc: d });
                      }}
                    >
                      <div className="card-top">
                        <span className="source-badge">{d.source}</span>
                        {d.status === "included" && (
                          <Check
                            size={14}
                            className="collection-check"
                            aria-label="已收录"
                          />
                        )}
                        <button
                          className={"favorite " + (d.favorite ? "on" : "")}
                          title="收藏文档"
                          onClick={(e) => {
                            e.stopPropagation();
                            patch(d.id, { favorite: !d.favorite });
                          }}
                        >
                          <Star
                            size={15}
                            fill={d.favorite ? "currentColor" : "none"}
                          />
                        </button>
                      </div>
                      <h2>
                        <Highlight text={d.title} q={search} />
                      </h2>
                      <p className="filename" title={d.path}>
                        <Highlight text={d.filename} q={search} />
                      </p>
                      <div className="card-bottom">
                        <span>
                          {new Date(d.mtime * 1000).toLocaleDateString("zh-CN")}{" "}
                          · {(d.size / 1024).toFixed(1)} KB
                        </span>
                      </div>
                    </article>
                  ))
                )}
                {!docs.length && (
                  <div className="empty">
                    <Search size={32} />
                    <h3>这里还没有文档</h3>
                    <p>通过导航或搜索查找文档，也可以重新扫描。</p>
                    <button
                      onClick={() => {
                        setQ("");
                        nav("all", "所有文件");
                      }}
                    >
                      查看所有文件
                    </button>
                  </div>
                )}
              </div>
              <div className="pagination">
                <span>
                  共 {total} 篇 · 第 {page + 1} 页
                </span>
                <button disabled={page === 0} onClick={() => setPage(page - 1)}>
                  上一页
                </button>
                <button
                  disabled={(page + 1) * 150 >= total}
                  onClick={() => setPage(page + 1)}
                >
                  下一页
                </button>
              </div>
            </section>
            <div
              className="resizer"
              onPointerDown={(e) => resize("middle", e)}
            />
          </>
        )}
        <section className="reader-pane">
          <ReaderToolbar
            hidden={chromeHidden}
            doc={doc}
            editing={editing}
            full={full}
            toc={toc}
            font={font}
            showLeft={showLeft}
            showMiddle={showMiddle}
            setFont={setFont}
            setToc={setToc}
            toggleFull={toggleFull}
            showNav={() => setShowLeft(true)}
            showList={() => setShowMiddle(true)}
            patch={patch}
            metadata={() => doc && setMetadataDoc(doc)}
            edit={() => {
              if (!doc || (dirty && !confirm("放弃未保存修改？"))) return;
              setEditing(!editing);
              setDraft(doc.content || "");
            }}
            copy={() => {
              if (doc) {
                navigator.clipboard.writeText(doc.absolute_path || doc.path);
                message("已复制原始文件路径");
              }
            }}
            openFile={(action) => {
              if (doc)
                api("/documents/" + doc.id + "/open", "POST", { action }).catch(
                  (e) => message(String(e)),
                );
            }}
            backups={async () => {
              if (doc) {
                setEditBackups(await api("/documents/" + doc.id + "/backups"));
                setModal("edit-backups");
              }
            }}
            onMenu={setMenuOpen}
          />
          {doc ? (
            <>
              {!!doc.missing && (
                <div className="missing-banner">
                  原文件丢失，正在显示上次索引内容。
                  <button onClick={() => setModal("settings")}>前往设置</button>
                </div>
              )}
              {editing && (
                <div className="edit-toolbar">
                  <b>{dirty ? "● 有未保存修改" : "Markdown 源码编辑"}</b>
                  <span className="muted">保存前自动备份 · 检测外部修改</span>
                  <button
                    disabled={saving || !dirty}
                    className="primary"
                    onClick={async () => {
                      setSaving(true);
                      try {
                        const d = await api<Doc>(
                          "/documents/" + doc.id + "/content",
                          "PUT",
                          { content: draft, expected_hash: doc.hash },
                        );
                        setDoc(d);
                        current.current = d;
                        setDraft(d.content || "");
                        await loadDocs();
                        message("已保存并更新索引");
                      } catch (e) {
                        message(String(e));
                      } finally {
                        setSaving(false);
                      }
                    }}
                  >
                    {saving ? "正在保存…" : "保存修改"}
                  </button>
                </div>
              )}
              <div className="reading-body">
                {editing && (
                  <div className="editor-pane">
                    <CodeMirror
                      value={draft}
                      height="100%"
                      extensions={[markdown()]}
                      onChange={setDraft}
                      theme={theme === "dark" ? "dark" : "light"}
                    />
                  </div>
                )}
                <div
                  ref={reader}
                  data-testid="reader-scroll"
                  className="reader-scroll"
                  onScroll={savePosition}
                  style={{ fontSize: font }}
                >
                  <div
                    className="reader-content"
                    style={{ maxWidth: readingWidth }}
                  >
                    <div className="document-header">
                      <div className="breadcrumb">
                        {doc.source}
                        <ChevronRight size={13} />
                        {doc.path.split("/").slice(1, -1).join(" / ") ||
                          "根目录"}
                      </div>
                      <h1>{doc.title}</h1>
                      <div className="reader-tags">
                        {doc.categories.map((c) => (
                          <span key={c.id}>
                            <Folder size={12} />
                            {c.name}
                          </span>
                        ))}
                        {doc.tags.map((t) => (
                          <span key={t.id}>#{t.name}</span>
                        ))}
                      </div>
                    </div>
                    <article className="markdown-body">
                      <Markdown
                        content={editing ? draft : doc.content || ""}
                        docId={doc.id}
                        onOpen={openFromMarkdown}
                        onNavigateHeading={jumpHeading}
                        theme={theme}
                      />
                    </article>
                  </div>
                </div>
                {toc && (
                  <aside className="outline">
                    <h4>文档目录</h4>
                    {headings.map((heading) => (
                      <a
                        key={heading.id}
                        className={activeHeading === heading.id ? "active" : ""}
                        aria-current={
                          activeHeading === heading.id ? "location" : undefined
                        }
                        style={{ paddingLeft: (heading.level - 1) * 10 }}
                        href={"#" + heading.id}
                        onClick={(e) => {
                          e.preventDefault();
                          jumpHeading(heading.id);
                        }}
                      >
                        {heading.text}
                      </a>
                    ))}
                  </aside>
                )}
              </div>
            </>
          ) : (
            <div className="welcome">
              <div className="welcome-icon">
                <BookOpen size={44} />
              </div>
              <h1>选择一篇文档，开始阅读。</h1>
              <p>笔记留在原处，有价值的知识随时收录。</p>
            </div>
          )}
        </section>
      </main>
      {notice && (
        <div role="status" className="toast" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
      {context && (
        <div
          className="context-menu"
          style={{
            left: Math.min(context.x, window.innerWidth - 180),
            top: Math.min(context.y, window.innerHeight - 230),
          }}
        >
          {[
            ["打开阅读", () => open(context.doc.id)],
            [
              context.doc.status === "included" ? "取消收录" : "收录",
              () =>
                patch(context.doc.id, {
                  status:
                    context.doc.status === "included"
                      ? "uncollected"
                      : "included",
                }),
            ],
            [
              context.doc.favorite ? "取消收藏" : "收藏",
              () => patch(context.doc.id, { favorite: !context.doc.favorite }),
            ],
            ["分类与标签", () => setMetadataDoc(context.doc)],
            [
              "复制路径",
              () =>
                api<Doc>("/documents/" + context.doc.id).then((d) =>
                  navigator.clipboard.writeText(d.absolute_path || d.path),
                ),
            ],
          ].map(([name, fn]) => (
            <button
              key={String(name)}
              onClick={() => {
                (fn as () => void)();
                setContext(null);
              }}
            >
              {String(name)}
            </button>
          ))}
        </div>
      )}
      {metadataDoc && (
        <Metadata
          doc={metadataDoc}
          tax={tax}
          onClose={() => setMetadataDoc(null)}
          onDone={refresh}
        />
      )}
      {modal === "taxonomy" && (
        <TaxonomyManager
          tax={tax}
          onClose={() => setModal("")}
          onDone={refresh}
        />
      )}
      {modal === "settings" && (
        <Settings
          onClose={() => setModal("")}
          onDone={refresh}
          theme={theme}
          setTheme={setTheme}
          font={font}
          setFont={setFont}
          autoHide={autoHide}
          setAutoHide={setAutoHide}
          readingWidth={readingWidth}
          setReadingWidth={setReadingWidth}
        />
      )}
      {modal === "edit-backups" && doc && (
        <Modal title="文档备份与恢复" onClose={() => setModal("")}>
          <p className="muted">
            每次保存前保留原文件备份。恢复同样会备份当前版本。
          </p>
          {editBackups.length ? (
            editBackups.map((name) => (
              <div className="backup-row" key={name}>
                <span>{name}</span>
                <button
                  onClick={async () => {
                    if (
                      confirm(
                        "将此备份恢复到原 Markdown 文件？当前版本会先备份。",
                      )
                    )
                      try {
                        await api("/documents/" + doc.id + "/restore", "POST", {
                          name,
                          expected_hash: doc.hash,
                          confirm: true,
                        });
                        await refresh();
                        setModal("");
                        message("已恢复文档备份");
                      } catch (e) {
                        message(String(e));
                      }
                  }}
                >
                  恢复
                </button>
              </div>
            ))
          ) : (
            <p>尚无编辑备份。</p>
          )}
          <button
            onClick={() => {
              if (dirty && !confirm("放弃当前编辑并重新加载？")) return;
              open(doc.id);
              setModal("");
            }}
          >
            <RefreshCw size={14} /> 重新加载原文件
          </button>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
