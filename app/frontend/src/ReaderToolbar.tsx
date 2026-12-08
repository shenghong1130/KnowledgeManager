import { useEffect, useRef, useState } from "react";
import {
  Check,
  Star,
  Tags,
  Edit3,
  List,
  Maximize,
  Minimize,
  MoreHorizontal,
  Copy,
  Folder,
  Code,
  PanelLeftOpen,
  Files,
  BookOpen,
} from "lucide-react";
import { Doc } from "./types";

type Props = {
  hidden: boolean;
  doc: Doc | null;
  editing: boolean;
  full: boolean;
  toc: boolean;
  font: number;
  showLeft: boolean;
  showMiddle: boolean;
  setFont: (n: number) => void;
  setToc: (v: boolean) => void;
  toggleFull: () => void;
  showNav: () => void;
  showList: () => void;
  patch: (ids: number[], values: object) => void;
  metadata: () => void;
  edit: () => void;
  copy: () => void;
  openFile: (action: string) => void;
  backups: () => void;
  onMenu: (open: boolean) => void;
};
export function ReaderToolbar(p: Props) {
  const [more, setMore] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    p.onMenu(more);
    return () => p.onMenu(false);
  }, [more, p.onMenu]);
  useEffect(() => {
    if (!more) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMore(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMore(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, [more]);
  const d = p.doc;
  return (
    <div
      className={"reader-toolbar " + (p.full ? "immersive-toolbar" : "")}
      aria-hidden={p.hidden && !p.full}
      inert={p.hidden && !p.full}
    >
      {!p.full && (
        <div className="inline primary-reader-actions">
          {!p.showLeft && (
            <button title="显示导航" onClick={p.showNav}>
              <PanelLeftOpen size={16} />
            </button>
          )}
          {!p.showMiddle && (
            <button title="显示列表" onClick={p.showList}>
              <Files size={16} />
            </button>
          )}
          {d ? (
            <>
              <button
                className={d.status === "included" ? "included" : ""}
                onClick={() =>
                  p.patch([d.id], {
                    status: d.status === "included" ? "pending" : "included",
                  })
                }
              >
                <Check size={15} />
                {d.status === "included" ? "取消收录" : "收录"}
              </button>
              <button
                onClick={() =>
                  p.patch([d.id], {
                    status: d.status === "ignored" ? "pending" : "ignored",
                  })
                }
              >
                {d.status === "ignored" ? "恢复" : "忽略"}
              </button>
              <button
                title="收藏"
                onClick={() => p.patch([d.id], { favorite: !d.favorite })}
              >
                <Star size={15} fill={d.favorite ? "currentColor" : "none"} />
              </button>
              <button title="分类与标签" onClick={p.metadata}>
                <Tags size={15} />
              </button>
            </>
          ) : (
            <span className="reader-label">
              <BookOpen size={15} />
              阅读空间
            </span>
          )}
        </div>
      )}
      <div className="inline secondary-reader-actions">
        <button
          title="缩小字号"
          onClick={() => p.setFont(Math.max(12, p.font - 1))}
        >
          A−
        </button>
        <button
          title="放大字号"
          onClick={() => p.setFont(Math.min(26, p.font + 1))}
        >
          A+
        </button>
        <button
          title="文档目录"
          className={p.toc ? "active" : ""}
          onClick={() => p.setToc(!p.toc)}
        >
          <List size={16} />
        </button>
        {d && !p.full && (
          <button
            title="编辑 Markdown"
            className={p.editing ? "active" : ""}
            disabled={!!d.missing}
            onClick={p.edit}
          >
            <Edit3 size={15} />
          </button>
        )}
        <button
          title="全屏阅读"
          aria-label={p.full ? "退出全屏阅读" : "全屏阅读"}
          onClick={p.toggleFull}
        >
          {p.full ? <Minimize size={16} /> : <Maximize size={16} />}
        </button>
        {d && !p.full && (
          <div className="reader-more" ref={ref}>
            <button
              title="更多文档操作"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            >
              <MoreHorizontal size={17} />
            </button>
            {more && (
              <div
                role="menu"
                className="reader-more-menu"
                onClick={() => setMore(false)}
              >
                <button title="复制原始路径" onClick={p.copy}>
                  <Copy size={15} />
                  复制原始路径
                </button>
                <button
                  title="资源管理器中定位"
                  onClick={() => p.openFile("explorer")}
                >
                  <Folder size={15} />
                  资源管理器中定位
                </button>
                <button
                  title="在 VS Code 中打开"
                  onClick={() => p.openFile("vscode")}
                >
                  <Code size={15} />在 VS Code 中打开
                </button>
                <button title="文档备份" onClick={p.backups}>
                  备份与重新加载
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
