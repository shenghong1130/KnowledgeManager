import { useEffect, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  FileText,
  Plus,
  Eye,
  EyeOff,
  FoldVertical,
  UnfoldVertical,
} from "lucide-react";
import type { Item } from "./types";
import "./sidebar-tree.css";

type Node = {
  key: string;
  name: string;
  count?: number;
  file?: boolean;
  children: Node[];
  select: () => void;
};

function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (typeof fallback === "boolean")
        return typeof saved === "boolean" ? saved : fallback;
      return saved && typeof saved === "object" && !Array.isArray(saved)
        ? saved
        : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* Storage may be unavailable. */
    }
  }, [key, value]);
  return [value, setValue] as const;
}

function useExpansion(key: string, defaultOpen: boolean) {
  const [expanded, setExpanded] = useStored<Record<string, boolean>>(key, {});
  const isOpen = (id: string) =>
    typeof expanded[id] === "boolean" ? expanded[id] : defaultOpen;
  const toggle = (id: string) =>
    setExpanded((old) => ({
      ...old,
      [id]: !(typeof old[id] === "boolean" ? old[id] : defaultOpen),
    }));
  const setAll = (nodes: Node[], open: boolean) => {
    setExpanded((old) => {
      const next = { ...old };
      const visit = (items: Node[]) =>
        items.forEach((node) => {
          if (node.children.length) next[node.key] = open;
          visit(node.children);
        });
      visit(nodes);
      return next;
    });
  };
  return { isOpen, toggle, setAll };
}

function SidebarTree({
  nodes,
  label,
  selected,
  expansion,
  onManage,
}: {
  nodes: Node[];
  label: string;
  selected: string;
  expansion: ReturnType<typeof useExpansion>;
  onManage?: () => void;
}) {
  const render = (node: Node, level: number) => {
    const branch = node.children.length > 0;
    const open = branch && expansion.isOpen(node.key);
    const Icon = node.file ? FileText : open ? FolderOpen : Folder;
    return (
      <div
        key={node.key}
        role="treeitem"
        aria-level={level}
        aria-expanded={branch ? open : undefined}
        aria-selected={node.key === selected}
        data-node-key={node.key}
      >
        <div
          className={"tree-row " + (node.key === selected ? "active" : "")}
          onContextMenu={
            onManage
              ? (event) => {
                  event.preventDefault();
                  onManage();
                }
              : undefined
          }
        >
          {branch ? (
            <button
              className="tree-toggle"
              title={(open ? "折叠 " : "展开 ") + node.name}
              aria-label={(open ? "折叠 " : "展开 ") + node.name}
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                expansion.toggle(node.key);
              }}
            >
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          ) : (
            <span className="tree-toggle-space" aria-hidden="true" />
          )}
          <button
            className="tree-label"
            title={node.name}
            aria-label={node.name}
            onClick={node.select}
            onKeyDown={(event) => {
              const item = event.currentTarget.closest('[role="treeitem"]');
              if (event.key === "ArrowRight" && branch) {
                event.preventDefault();
                if (!open) expansion.toggle(node.key);
                else
                  item
                    ?.querySelector<HTMLButtonElement>(
                      '[role="group"] .tree-label',
                    )
                    ?.focus();
              } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                if (open) expansion.toggle(node.key);
                else
                  item?.parentElement
                    ?.closest('[role="treeitem"]')
                    ?.querySelector<HTMLButtonElement>(".tree-label")
                    ?.focus();
              } else if (
                event.key === "ArrowDown" ||
                event.key === "ArrowUp" ||
                event.key === "Home" ||
                event.key === "End"
              ) {
                event.preventDefault();
                const buttons = Array.from(
                  event.currentTarget
                    .closest('[role="tree"]')!
                    .querySelectorAll<HTMLButtonElement>(".tree-label"),
                );
                const current = buttons.indexOf(event.currentTarget);
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? buttons.length - 1
                      : current + (event.key === "ArrowDown" ? 1 : -1);
                buttons[
                  Math.max(0, Math.min(buttons.length - 1, next))
                ]?.focus();
              }
            }}
          >
            <Icon size={15} className="tree-folder-icon" />
            <span className="tree-name">{node.name}</span>
            {!!node.count && <small className="tree-count">{node.count}</small>}
          </button>
        </div>
        {open && (
          <div className="tree-children" role="group">
            {node.children.map((child) => render(child, level + 1))}
          </div>
        )}
      </div>
    );
  };
  return (
    <div role="tree" aria-label={label} className="sidebar-tree">
      {nodes.map((node) => render(node, 1))}
    </div>
  );
}

export function KnowledgeCategories({
  items,
  selected,
  onSelect,
  onManage,
}: {
  items: Item[];
  selected: number;
  onSelect: (item: Item) => void;
  onManage: () => void;
}) {
  const expansion = useExpansion("km-category-expanded", true);
  const [hideEmpty, setHideEmpty] = useStored("km-category-hide-empty", true);
  const build = (parent: number | null): Node[] =>
    items
      .filter((item) => (item.parent_id ?? null) === parent)
      .map((item) => ({
        key: String(item.id),
        name: item.name,
        count: item.count || 0,
        select: () => onSelect(item),
        children: build(item.id),
      }));
  const nodes = build(null);
  const populated = (items: Node[]): Node[] =>
    items
      .map((node) => ({ ...node, children: populated(node.children) }))
      .filter((node) => !!node.count || node.children.length > 0);
  const visible = hideEmpty ? populated(nodes) : nodes;
  return (
    <section className="category-section" aria-label="知识分类导航">
      <div className="side-heading tree-heading">
        <span>知识分类</span>
        <div className="tree-heading-actions">
          <button
            title={hideEmpty ? "显示空分类" : "隐藏空分类"}
            aria-pressed={!hideEmpty}
            onClick={() => setHideEmpty(!hideEmpty)}
          >
            {hideEmpty ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
          <button
            title="展开全部分类"
            onClick={() => expansion.setAll(nodes, true)}
          >
            <UnfoldVertical size={14} />
          </button>
          <button
            title="折叠全部分类"
            onClick={() => expansion.setAll(nodes, false)}
          >
            <FoldVertical size={14} />
          </button>
          <button title="管理分类与标签" onClick={onManage}>
            <Plus size={15} />
          </button>
        </div>
      </div>
      <SidebarTree
        nodes={visible}
        label="知识分类"
        selected={String(selected)}
        expansion={expansion}
        onManage={onManage}
      />
      {!visible.length && (
        <p className="tree-empty">
          暂无有文档的分类，可显示空分类或通过 ＋ 管理。
        </p>
      )}
    </section>
  );
}

type SourceRow = { id: number; path: string; source: string };
export function SourceTree({
  rows,
  source,
  folder,
  documentId,
  onFolder,
  onOpen,
}: {
  rows: SourceRow[];
  source: string;
  folder: string;
  documentId?: number;
  onFolder: (source: string, path: string) => void;
  onOpen: (id: number) => void;
}) {
  const expansion = useExpansion("km-source-expanded", false);
  type FolderNode = {
    children: Map<string, FolderNode>;
    path: string;
    id?: number;
    count: number;
  };
  const roots = new Map<string, FolderNode>(
    ["Intern", "FYP", "program"].map((name) => [
      name,
      { children: new Map(), path: "", count: 0 },
    ]),
  );
  for (const row of rows) {
    const parts = row.path.split("/");
    let node = roots.get(row.source);
    if (!node) continue;
    node.path = parts[0];
    node.count++;
    for (let index = 1; index < parts.length; index++) {
      const path = parts.slice(0, index + 1).join("/");
      if (!node.children.has(parts[index]))
        node.children.set(parts[index], {
          children: new Map(),
          path,
          count: 0,
        });
      node = node.children.get(parts[index])!;
      node.count++;
    }
    node.id = row.id;
  }
  let selected = "";
  const build = (
    node: FolderNode,
    name: string,
    origin: string,
    root = false,
  ): Node => {
    const key = root
      ? "root:" + origin
      : node.id !== undefined
        ? "file:" + node.id
        : "folder:" + node.path;
    if (
      source
        ? origin === source && node.path === folder && node.id === undefined
        : node.id === documentId && documentId !== undefined
    )
      selected = key;
    return {
      key,
      name,
      file: node.id !== undefined,
      count: node.id === undefined ? node.count : undefined,
      select: () =>
        node.id !== undefined ? onOpen(node.id) : onFolder(origin, node.path),
      children: Array.from(node.children, ([childName, child]) =>
        build(child, childName, origin),
      ),
    };
  };
  const nodes = Array.from(roots, ([name, node]) =>
    build(node, name, name, true),
  );
  return (
    <SidebarTree
      nodes={nodes}
      label="项目来源"
      selected={selected}
      expansion={expansion}
    />
  );
}
