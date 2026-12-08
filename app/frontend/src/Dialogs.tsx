import { useEffect, useState } from "react";
import { api, download } from "./api";
import type { Doc, Item, Taxonomy } from "./types";
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="modal-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={"modal " + (wide ? "wide" : "")}
      >
        <header>
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
export function Metadata({
  docs,
  tax,
  onClose,
  onDone,
}: {
  docs: Doc[];
  tax: Taxonomy;
  onClose: () => void;
  onDone: () => void;
}) {
  const single = docs.length === 1;
  const [cats, setCats] = useState<number[]>(
    single ? docs[0].categories.map((x) => x.id) : [],
  );
  const [tags, setTags] = useState<number[]>(
    single ? docs[0].tags.map((x) => x.id) : [],
  );
  const [type, setType] = useState(
    single ? String(docs[0].type_id || "") : "keep",
  );
  const [applyCats, setApplyCats] = useState(single);
  const [applyTags, setApplyTags] = useState(single);
  const [error, setError] = useState("");
  const toggle = (id: number, arr: number[], set: (x: number[]) => void) =>
    set(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  return (
    <Modal title={`管理分类与标签 · ${docs.length} 篇文档`} onClose={onClose}>
      <p className="muted">虚拟分类和标签保存在数据库中。</p>
      <label>
        文档类型
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {!single && <option value="keep">保持原类型</option>}
          <option value="">未指定</option>
          {tax.types.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <h3>
        <input
          type="checkbox"
          checked={applyCats}
          onChange={(e) => setApplyCats(e.target.checked)}
        />{" "}
        设置知识分类
      </h3>
      <div className="checks">
        {tax.categories.map((x) => (
          <label key={x.id}>
            <input
              type="checkbox"
              checked={cats.includes(x.id)}
              onChange={() => toggle(x.id, cats, setCats)}
            />
            {x.name}
          </label>
        ))}
      </div>
      <h3>
        <input
          type="checkbox"
          checked={applyTags}
          onChange={(e) => setApplyTags(e.target.checked)}
        />{" "}
        设置标签
      </h3>
      <div className="checks">
        {tax.tags.map((x) => (
          <label key={x.id}>
            <input
              type="checkbox"
              checked={tags.includes(x.id)}
              onChange={() => toggle(x.id, tags, setTags)}
            />
            {x.name}
          </label>
        ))}
        {!tax.tags.length && (
          <span className="muted">先在「分类与标签」中创建标签。</span>
        )}
      </div>
      {!single && (
        <p className="muted">
          勾选的字段将替换这些文档的现有关联；未勾选的字段保持原值。
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <footer>
        <button onClick={onClose}>取消</button>
        <button
          className="primary"
          onClick={async () => {
            try {
              await api("/documents", "PATCH", {
                ids: docs.map((d) => d.id),
                ...(applyCats ? { category_ids: cats } : {}),
                ...(applyTags ? { tag_ids: tags } : {}),
                ...(type === "keep"
                  ? {}
                  : type
                    ? { type_id: Number(type) }
                    : { clear_type: true }),
              });
              onDone();
              onClose();
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          保存管理信息
        </button>
      </footer>
    </Modal>
  );
}
export function TaxonomyManager({
  tax,
  onClose,
  onDone,
}: {
  tax: Taxonomy;
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<keyof Taxonomy>("categories");
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [edit, setEdit] = useState<Item | null>(null);
  const [error, setError] = useState("");
  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      onDone();
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <Modal title="分类、标签与文档类型" onClose={onClose} wide>
      <div className="tabs">
        {(
          [
            ["categories", "知识分类"],
            ["tags", "标签"],
            ["types", "文档类型"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            className={kind === k ? "active" : ""}
            onClick={() => {
              setKind(k);
              setEdit(null);
              setName("");
              setParent("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="taxonomy-list">
        {tax[kind].map((x) => (
          <div
            key={x.id}
            draggable={kind === "categories"}
            onDragStart={(e) =>
              e.dataTransfer.setData("text/plain", String(x.id))
            }
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const moved = tax.categories.find(
                (c) => c.id === Number(e.dataTransfer.getData("text/plain")),
              );
              if (moved)
                act(() =>
                  api(`/taxonomy/categories/${moved.id}`, "PUT", {
                    ...moved,
                    parent_id: x.parent_id,
                    position: (x.position || 0) - 1,
                  }),
                );
            }}
          >
            <span>
              {kind === "categories" ? "⠿ " : ""}
              {x.parent_id ? "↳ " : ""}
              {x.name}
            </span>
            <small>{x.count !== undefined ? `${x.count} 篇` : ""}</small>
            <button
              onClick={() => {
                setEdit(x);
                setName(x.name);
                setParent(String(x.parent_id || ""));
              }}
            >
              修改
            </button>
            {kind === "tags" && (
              <button
                onClick={() => {
                  const target = prompt("合并到哪个标签？输入标签名称");
                  const dst = tax.tags.find((t) => t.name === target);
                  if (dst && confirm(`将「${x.name}」合并到「${dst.name}」？`))
                    act(() =>
                      api("/tags/merge", "POST", {
                        source_id: x.id,
                        target_id: dst.id,
                      }),
                    );
                }}
              >
                合并
              </button>
            )}
            <button
              onClick={() => {
                if (
                  confirm(`删除「${x.name}」？原文件将保留，子分类移到顶层。`)
                )
                  act(() => api(`/taxonomy/${kind}/${x.id}`, "DELETE"));
              }}
            >
              删除
            </button>
          </div>
        ))}
      </div>
      <div className="form-row">
        <input
          placeholder={edit ? "新名称" : "新增名称"}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {kind === "categories" && (
          <select value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">顶层分类</option>
            {tax.categories
              .filter((c) => c.id !== edit?.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        )}
        <button
          className="primary"
          onClick={() =>
            act(async () => {
              await api(
                `/taxonomy/${kind}${edit ? "/" + edit.id : ""}`,
                edit ? "PUT" : "POST",
                {
                  name,
                  parent_id: parent ? Number(parent) : null,
                  position: edit?.position || tax[kind].length,
                },
              );
              setName("");
              setEdit(null);
              setParent("");
            })
          }
        >
          {edit ? "保存修改" : "添加"}
        </button>
        {edit && (
          <button
            onClick={() => {
              setEdit(null);
              setName("");
            }}
          >
            取消
          </button>
        )}
      </div>
      {kind === "categories" && (
        <p className="muted">
          拖动分类到另一分类上方调整同级顺序；点击修改可调整父分类。
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  );
}
export function Settings({
  onClose,
  onDone,
  theme,
  setTheme,
  font,
  setFont,
  autoHide,
  setAutoHide,
  readingWidth,
  setReadingWidth,
}: {
  onClose: () => void;
  onDone: () => void;
  theme: string;
  setTheme: (s: string) => void;
  font: number;
  setFont: (n: number) => void;
  autoHide: boolean;
  setAutoHide: (v: boolean) => void;
  readingWidth: number;
  setReadingWidth: (v: number) => void;
}) {
  const [config, setConfig] = useState<any>(null);
  const [backups, setBackups] = useState<string[]>([]);
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api("/settings").then(setConfig);
    api("/backups").then(setBackups);
  }, []);
  async function run(fn: () => Promise<any>) {
    setBusy(true);
    try {
      const r = await fn();
      setMessage(r?.errors?.length ? r.errors.join("\n") : "操作完成");
      onDone();
      setBackups(await api("/backups"));
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (!config)
    return (
      <Modal title="系统设置" onClose={onClose}>
        正在加载…
      </Modal>
    );
  return (
    <Modal title="系统设置" onClose={onClose} wide>
      <div className="settings-grid">
        <section>
          <h3>扫描与监听</h3>
          <p className="muted">根目录：{config.root_dir}</p>
          {Object.entries(config.scan.sources).map(([name, folder]) => (
            <label className="source-setting" key={name}>
              <input
                type="checkbox"
                checked={config.scan.enabled.includes(name)}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    scan: {
                      ...config.scan,
                      enabled: e.target.checked
                        ? [...config.scan.enabled, name]
                        : config.scan.enabled.filter((x: string) => x !== name),
                    },
                  })
                }
              />
              <b>{name}</b>
              <small>{String(folder)}</small>
            </label>
          ))}
          <label>
            排除目录（每行一项）
            <textarea
              value={config.scan.exclude_dirs.join("\n")}
              onChange={(e) =>
                setConfig({
                  ...config,
                  scan: {
                    ...config.scan,
                    exclude_dirs: e.target.value.split("\n").filter(Boolean),
                  },
                })
              }
            />
          </label>
          <label>
            排除文件规则（glob，每行一项）
            <textarea
              placeholder="**/草稿/*\n*.bak.md"
              value={config.scan.exclude_patterns.join("\n")}
              onChange={(e) =>
                setConfig({
                  ...config,
                  scan: {
                    ...config.scan,
                    exclude_patterns: e.target.value
                      .split("\n")
                      .filter(Boolean),
                  },
                })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={config.scan.watch_enabled}
              onChange={(e) =>
                setConfig({
                  ...config,
                  scan: { ...config.scan, watch_enabled: e.target.checked },
                })
              }
            />{" "}
            自动监听文件变化（每 120 秒校准）
          </label>
          <button
            disabled={busy}
            className="primary"
            onClick={() => run(() => api("/settings", "PUT", config))}
          >
            保存扫描配置
          </button>
          <div className="form-row">
            <button
              disabled={busy}
              onClick={() => run(() => api("/scan", "POST"))}
            >
              重新扫描
            </button>
            <button
              disabled={busy}
              onClick={() => run(() => api("/search/rebuild", "POST"))}
            >
              重建搜索索引
            </button>
          </div>
        </section>
        <section>
          <h3>阅读与外观</h3>
          <label>
            主题
            <select value={theme} onChange={(e) => setTheme(e.target.value)}>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <label>
            阅读字号：{font}px
            <input
              type="range"
              min="12"
              max="26"
              value={font}
              onChange={(e) => setFont(Number(e.target.value))}
            />
          </label>
          <label>
            正文最大宽度：{readingWidth}px
            <input
              aria-label="正文最大宽度"
              type="range"
              min="640"
              max="1200"
              step="40"
              value={readingWidth}
              onChange={(e) => setReadingWidth(Number(e.target.value))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={autoHide}
              onChange={(e) => setAutoHide(e.target.checked)}
            />{" "}
            阅读时自动隐藏顶部工具栏
          </label>
          <p className="muted">
            向下阅读收起，向上或移到顶部恢复。搜索和编辑期间保持显示。
          </p>
          <h3>数据与备份</h3>
          <p className="muted">
            备份保存在 data/backups。恢复前自动备份当前数据库。
          </p>
          <button
            disabled={busy}
            onClick={() => run(() => api("/backups", "POST"))}
          >
            创建数据库备份
          </button>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="">选择数据库备份</option>
            {backups.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <button
            disabled={!selected || busy}
            onClick={() => {
              if (confirm("确认恢复数据库？当前管理信息将被备份并覆盖。"))
                run(() =>
                  api("/backups/restore", "POST", {
                    name: selected,
                    confirm: true,
                  }),
                );
            }}
          >
            恢复数据库
          </button>
          <h3>迁移管理信息</h3>
          <button
            onClick={() =>
              run(async () =>
                download(
                  "KnowledgeManager-管理信息.json",
                  await api("/management/export"),
                ),
              )
            }
          >
            导出 JSON
          </button>
          <label className="file-input">
            导入 JSON
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (
                  file &&
                  confirm(
                    "导入会覆盖相同路径文档的分类、标签和状态，确认继续？",
                  )
                )
                  run(async () =>
                    api("/management/import", "POST", {
                      data: JSON.parse(await file.text()),
                      confirm: true,
                    }),
                  );
              }}
            />
          </label>
          <h3>阅读历史</h3>
          <button
            onClick={() => {
              if (confirm("确认清除全部阅读历史和阅读进度？"))
                run(() => api("/reading", "DELETE"));
            }}
          >
            清除阅读历史
          </button>
        </section>
      </div>
      {message && <pre className="message">{message}</pre>}
    </Modal>
  );
}
