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
  ChevronDown,
  Star,
  Inbox,
  Library,
  Files,
  Clock,
  FileWarning,
  Archive,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  Maximize,
  Minimize,
  Plus,
  Tags,
  Code,
  ExternalLink,
  Copy,
  Edit3,
  List,
  Table2,
  Check,
  MoreHorizontal,
} from "lucide-react";
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { api } from "./api";
import { Markdown, slug } from "./Markdown";
import { Metadata, Modal, Settings, TaxonomyManager } from "./Dialogs";
import { Doc, Item, Taxonomy, statuses } from "./types";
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
    [type, setType] = useState(0),
    [folder, setFolder] = useState(""),
    [sort, setSort] = useState("mtime"),
    [title, setTitle] = useState("所有文件"),
    [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]),
    [theme, setTheme] = useState(() => pref("theme", "light")),
    [font, setFont] = useState(() => pref("font", 16)),
    [left, setLeft] = useState(() => pref("left", 238)),
    [middle, setMiddle] = useState(() => pref("middle", 390)),
    [showLeft, setShowLeft] = useState(true),
    [showMiddle, setShowMiddle] = useState(true),
    [full, setFull] = useState(false),
    [table, setTable] = useState(false),
    [toc, setToc] = useState(false);
  const [modal, setModal] = useState(""),
    [metaDocs, setMetaDocs] = useState<Doc[]>([]),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [context, setContext] = useState<{ x: number; y: number; doc: Doc } | null>(
      null,
    );
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState(""),
    [saving, setSaving] = useState(false),
    [progress, setProgress] = useState(0),
    [editBackups, setEditBackups] = useState<string[]>([]);
  const reader = useRef<HTMLDivElement>(null),
    current = useRef<Doc | null>(null),
    progressRef = useRef(0),
    scrollSave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    opened = useRef(0),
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
    blocked: editing || !!q || !!modal || metaDocs.length > 0 || menuOpen,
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
      type_id: String(type),
      sort,
      folder,
      offset: String(page * 150),
      limit: "150",
    });
    if (["pending", "included", "ignored", "knowledge"].includes(view))
      p.set("status", view === "knowledge" ? "included" : view);
    else if (view !== "all") p.set("view", view);
    const seq = ++requestSeq.current;
    const r = await api("/documents?" + p);
    if (seq === requestSeq.current) {
      setDocs(r.items);
      setTotal(r.total);
    }
  }, [search, source, category, tag, type, sort, folder, page, view]);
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
        progress: progressRef.current,
        seconds: Math.min(
          300,
          Math.max(0, Math.round((Date.now() - opened.current) / 1000)),
        ),
      });
      opened.current = Date.now();
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      if (current.current && !document.hidden) flush().catch(() => {});
    }, 30000);
    const leave = () => {
      if (current.current)
        fetch("/api/reading/" + current.current.id, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ progress: progressRef.current, seconds: 0 }),
          keepalive: true,
        });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(timer);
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
      progressRef.current = d.progress;
      setProgress(d.progress);
      opened.current = Date.now();
      await api("/reading/" + id, "PUT", { progress: d.progress, seconds: 0 });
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
              Math.max(0, el.scrollHeight - el.clientHeight) * d.progress;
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
  async function patch(ids: number[], values: object) {
    try {
      await api("/documents", "PATCH", { ids, ...values });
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
    setSelected([]);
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
  const updateProgress = () => {
    const el = reader.current;
    if (!el) return;
    const value =
      el.scrollHeight <= el.clientHeight
        ? 1
        : Math.min(1, el.scrollTop / (el.scrollHeight - el.clientHeight));
    progressRef.current = value;
    setProgress(value);
    clearTimeout(scrollSave.current);
    scrollSave.current = setTimeout(() => flush().catch(() => {}), 1000);
  };
  const navigation = [
    ["knowledge", "全部知识", Library],
    ["all", "所有文件", Files],
    ["pending", "待筛选", Inbox],
    ["included", "已收录", Check],
    ["ignored", "已忽略", Archive],
    ["favorites", "我的收藏", Star],
    ["recent", "最近阅读", Clock],
    ["missing", "文件丢失", FileWarning],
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
                    {["all", "pending", "included", "ignored"].includes(v) && (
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
              <div className="local-note">
                <span className="dot" /> 数据仅保存在本机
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
                  <p className="eyebrow">YOUR COLLECTION</p>
                  <h1>
                    {search ? "搜索结果" : title}
                    <small>{total}</small>
                  </h1>
                </div>
                <div className="inline">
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
              <div className="filters">
                <select
                  aria-label="来源筛选"
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="">所有来源</option>
                  {["Intern", "FYP", "program"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <select
                  aria-label="类型筛选"
                  value={type}
                  onChange={(e) => {
                    setType(Number(e.target.value));
                    setPage(0);
                  }}
                >
                  <option value="0">所有类型</option>
                  {tax.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="文档排序"
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  <option value="mtime">最近修改</option>
                  <option value="name">名称排序</option>
                  <option value="read">最近阅读</option>
                </select>
              </div>
              <div className="filters metadata-filters">
                <select
                  aria-label="分类筛选"
                  value={category}
                  onChange={(e) => {
                    setCategory(Number(e.target.value));
                    setPage(0);
                  }}
                >
                  <option value="0">所有分类</option>
                  {tax.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="标签筛选"
                  value={tag}
                  onChange={(e) => {
                    setTag(Number(e.target.value));
                    setPage(0);
                  }}
                >
                  <option value="0">所有标签</option>
                  {tax.tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="状态筛选"
                  value={
                    ["pending", "included", "ignored"].includes(view)
                      ? view
                      : "all"
                  }
                  onChange={(e) => {
                    setView(e.target.value);
                    setPage(0);
                  }}
                >
                  <option value="all">全部状态</option>
                  {Object.entries(statuses).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="selection-bar">
                <label>
                  <input
                    type="checkbox"
                    aria-label="全选当前页"
                    checked={
                      !!docs.length &&
                      docs.every((d) => selected.includes(d.id))
                    }
                    onChange={(e) =>
                      setSelected(e.target.checked ? docs.map((d) => d.id) : [])
                    }
                  />
                  {selected.length ? `已选 ${selected.length} 篇` : "选择文档"}
                </label>
                {selected.length > 0 ? (
                  <>
                    <button
                      onClick={() => patch(selected, { status: "included" })}
                    >
                      收录
                    </button>
                    <button
                      onClick={() => patch(selected, { status: "ignored" })}
                    >
                      忽略
                    </button>
                    <button
                      title="批量分类与标签"
                      onClick={() =>
                        setMetaDocs(docs.filter((d) => selected.includes(d.id)))
                      }
                    >
                      <Tags size={14} />
                    </button>
                  </>
                ) : (
                  <small>原文件索引</small>
                )}
              </div>
              <div className="document-scroll">
                {table ? (
                  <table className="doc-table">
                    <thead>
                      <tr>
                        {[
                          "选择",
                          "文档",
                          "来源 / 类型",
                          "分类 / 标签",
                          "状态",
                          "大小 / 修改时间",
                        ].map((x) => (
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
                            <input
                              type="checkbox"
                              checked={selected.includes(d.id)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setSelected(
                                  e.target.checked
                                    ? [...selected, d.id]
                                    : selected.filter((id) => id !== d.id),
                                )
                              }
                            />
                          </td>
                          <td>
                            <b>{d.title}</b>
                            <small>{d.filename}</small>
                          </td>
                          <td>
                            {d.source}
                            <small>{d.type_name || "未指定"}</small>
                          </td>
                          <td>
                            {d.categories.map((x) => x.name).join("、")}
                            <small>
                              {d.tags.map((x) => "#" + x.name).join(" ")}
                            </small>
                          </td>
                          <td>
                            {statuses[d.status]} {d.favorite ? "★" : ""}
                            {d.missing ? " · 丢失" : ""}
                          </td>
                          <td>
                            {(d.size / 1024).toFixed(1)} KB
                            <small>
                              {new Date(d.mtime * 1000).toLocaleDateString(
                                "zh-CN",
                              )}
                            </small>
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
                        <input
                          aria-label={"选择 " + d.title}
                          type="checkbox"
                          checked={selected.includes(d.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? [...selected, d.id]
                                : selected.filter((id) => id !== d.id),
                            )
                          }
                        />
                        <span className="source-badge">{d.source}</span>
                        <span className={"status " + d.status}>
                          {statuses[d.status]}
                        </span>
                        <button
                          className={"favorite " + (d.favorite ? "on" : "")}
                          title="收藏文档"
                          onClick={(e) => {
                            e.stopPropagation();
                            patch([d.id], { favorite: !d.favorite });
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
                      {search && (
                        <p className="snippet">
                          <Highlight text={d.snippet || ""} q={search} />
                        </p>
                      )}
                      <div className="card-tags">
                        {d.type_name && (
                          <span>
                            <Highlight text={d.type_name} q={search} />
                          </span>
                        )}
                        {d.categories.slice(0, 2).map((t) => (
                          <span key={t.id}>
                            <Highlight text={t.name} q={search} />
                          </span>
                        ))}
                        {d.tags.map((t) => (
                          <small key={t.id}>
                            #<Highlight text={t.name} q={search} />
                          </small>
                        ))}
                      </div>
                      <div className="card-bottom">
                        <span>
                          {new Date(d.mtime * 1000).toLocaleDateString("zh-CN")}{" "}
                          · {(d.size / 1024).toFixed(1)} KB
                        </span>
                        {d.missing ? (
                          <span className="error">原文件丢失</span>
                        ) : (
                          <span>
                            {d.progress > 0
                              ? `已读 ${Math.round(d.progress * 100)}%`
                              : "尚未阅读"}
                          </span>
                        )}
                      </div>
                    </article>
                  ))
                )}
                {!docs.length && (
                  <div className="empty">
                    <Search size={32} />
                    <h3>这里还没有文档</h3>
                    <p>调整筛选条件，或扫描来源目录。</p>
                    <button
                      onClick={() => {
                        setQ("");
                        setType(0);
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
            metadata={() => doc && setMetaDocs([doc])}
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
                  <button
                    onClick={async () => {
                      const path = prompt(
                        "输入新的原文件路径（必须在三个来源中）",
                      );
                      if (path)
                        try {
                          try {
                            await api(
                              "/documents/" + doc.id + "/relink",
                              "POST",
                              { path },
                            );
                          } catch (e) {
                            if (
                              String(e).includes("已有索引") &&
                              confirm(String(e))
                            )
                              await api(
                                "/documents/" + doc.id + "/relink",
                                "POST",
                                { path, confirm: true },
                              );
                            else throw e;
                          }
                          await refresh();
                        } catch (e) {
                          message(String(e));
                        }
                    }}
                  >
                    手动重新关联
                  </button>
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
                  onScroll={updateProgress}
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
                      <div className="document-meta">
                        <span className={"status " + doc.status}>
                          {statuses[doc.status]}
                        </span>
                        <span>{doc.type_name || "未指定类型"}</span>
                        <span>
                          {new Date(doc.mtime * 1000).toLocaleDateString(
                            "zh-CN",
                          )}{" "}
                          更新
                        </span>
                        <span>{(doc.size / 1024).toFixed(1)} KB</span>
                      </div>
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
                    <div className="end-note">— 已到达文档末尾 —</div>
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
              <div className="reading-footer">
                <span>{doc.filename}</span>
                <span>
                  {Math.round(progress * 100)}%{" "}
                  <span className="progress-track">
                    <span style={{ width: `${progress * 100}%` }} />
                  </span>
                </span>
              </div>
            </>
          ) : (
            <div className="welcome">
              <div className="welcome-icon">
                <BookOpen size={44} />
              </div>
              <p className="eyebrow">A PLACE FOR YOUR KNOWLEDGE</p>
              <h1>把零散的笔记，连成知识。</h1>
              <p>
                从左侧选择一篇文档，开始阅读与整理。
                <br />
                原文件留在原处，你的知识在这里汇集。
              </p>
              <div className="welcome-stats">
                <div>
                  <b>{stats.total || 0}</b>
                  <span>已发现文档</span>
                </div>
                <div>
                  <b>{stats.included || 0}</b>
                  <span>已收录知识</span>
                </div>
                <div>
                  <b>3</b>
                  <span>本地来源</span>
                </div>
              </div>
              <button
                className="primary"
                onClick={() => {
                  nav("pending", "待筛选");
                  if (docs.length) open(docs[0].id);
                }}
              >
                开始整理 <ChevronRight size={16} />
              </button>
            </div>
          )}
        </section>
      </main>
      <footer className="statusbar">
        <span>
          <span className="dot" /> 本地知识库
        </span>
        <span>总计 {stats.total || 0}</span>
        <span>已收录 {stats.included || 0}</span>
        <span>待筛选 {stats.pending || 0}</span>
        <span>已忽略 {stats.ignored || 0}</span>
        <div className="spacer" />
        <span>{stats.watch_running ? "自动监听已启用" : "自动监听未运行"}</span>
        <span>
          最近扫描{" "}
          {stats.last_scan
            ? new Date(stats.last_scan * 1000).toLocaleTimeString("zh-CN")
            : "—"}
        </span>
        <button title="分类与标签管理" onClick={() => setModal("taxonomy")}>
          <Tags size={13} />
        </button>
      </footer>
      {notice && (
        <div role="status" className="toast" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
      {(stats.errors?.length > 0 || stats.watch_errors?.length > 0) && (
        <button
          className="scan-warning"
          onClick={() =>
            message(
              [...(stats.errors || []), ...(stats.watch_errors || [])].join(
                "\n",
              ),
            )
          }
        >
          扫描 / 监听提示
        </button>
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
            ["收录", () => patch([context.doc.id], { status: "included" })],
            ["忽略", () => patch([context.doc.id], { status: "ignored" })],
            [
              "恢复待筛选",
              () => patch([context.doc.id], { status: "pending" }),
            ],
            ["分类与标签", () => setMetaDocs([context.doc])],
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
      {metaDocs.length > 0 && (
        <Metadata
          docs={metaDocs}
          tax={tax}
          onClose={() => setMetaDocs([])}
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
