# KnowledgeManager 个人知识管理系统

本地管理 Intern、FYP、program 中的 Markdown：原文件保留原位，分类、标签、收录、收藏和阅读进度存储在 SQLite。React + TypeScript 前端、FastAPI 后端，生产模式单端口运行，无 AI 或文档上传功能。

![浅色阅读界面](assets/screenshot.png)
![深色阅读界面](assets/screenshot-dark.png)

截图来自真实运行的生产前端与 FastAPI，使用独立临时目录中的公开测试文档，不展示私人笔记。

## 核心功能

- 三栏独立滚动、拖拽宽度、分类树、标签与批量收录/忽略，支持中英文全文搜索及自动变化监听。
- 48px 简洁顶部栏和单层阅读工具栏；下滚隐藏、上滚恢复，也可移到顶部或点击按钮展开。在设置中可关闭自动隐藏。
- 适配两种主题的代码高亮与复制，保留纯文本、ASCII 图的原始空格，长代码和表格独立横向滚动。
- 支持 `$…$`、`$$…$$`、`\(…\)`、`\[…\]` 数学公式；不改写原文或代码块。
- Mermaid 流程、时序、状态、ER、类图等支持缩放、拖动、全屏，错误时可查看源码。
- PNG/JPG/SVG 图片按原文件目录解析，支持中文与空格路径、缩放预览；SVG 使用图片上下文和 CSP 沙箱隔离。
- 沉浸阅读隐藏左右栏和全局顶部栏，保留轻量目录、字号和退出入口，Esc 返回原布局。
- CodeMirror 在线编辑与实时预览，保留未保存提醒、备份、外部修改冲突检测；阅读进度、最近阅读与当前章节目录联动。

## 安装与使用

需要 Windows、Python 3.11+、Node.js 22.12+ 或 Node.js 24。安装依赖时需要网络，正常运行只使用项目自己的 Python 虚拟环境。

```powershell
git clone https://github.com/shenghong1130/KnowledgeManager.git
cd KnowledgeManager
.\scripts\setup.ps1
.\scripts\start.ps1
# 停止本项目创建的服务
.\scripts\stop.ps1
```

访问 **[http://127.0.0.1:8502](http://127.0.0.1:8502)**。只监听本机地址，端口被其他应用占用时会报错，不会停止其他项目。已安装的项目可直接使用 start/stop，重复 setup 会保留本地数据。

首次安装会从 `config/settings.example.yaml` 生成本地 `config/settings.yaml`。模板中的 `root_dir: ..` 相对于项目目录解析，默认只扫描同级的 Intern、FYP、program。如果实际文件夹名称不同，在本地配置的 `scan.sources` 中调整对应映射；现有项目的本地映射不会被覆盖。

## 数据位置与隐私

| 位置 | 内容 | Git |
| --- | --- | --- |
| `config/settings.example.yaml` | 可迁移的配置模板 | 提交 |
| `config/settings.yaml` | 本机来源路径和排除规则 | 忽略 |
| `data/knowledge.db` 及 WAL/SHM | 正文全文索引、分类、标签与阅读记录 | 忽略 |
| `data/backups/` | 数据库和编辑备份 | 忽略 |
| `data/server*.log`、`data/server.json` | 日志及进程身份 | 忽略 |
| 浏览器 localStorage | 主题、栏宽、字号、正文宽度和工具栏设置 | 不上传 |

数据库备份不包含原项目文件、附件和配置；迁移时需同时迁移这些内容。数据库可能包含私人正文，请勿分享。只有明确保存编辑或确认恢复编辑备份才写原 Markdown，收录/忽略及删除虚拟分类不会删除原文件。原始 HTML 不执行，HTML/可执行附件仍以下载方式提供。

外部 HTTP/HTTPS 图片由浏览器按文档引用加载，外部链接在点击后打开。该应用面向本机单用户，勿公开端口。数据库损坏时会保留原库并报错；停止服务后保留损坏库及其 WAL/SHM，再从已确认可用的备份恢复。

## 测试与截图

```powershell
.\.venv\Scripts\python.exe -m pytest tests\backend -q
cd app\frontend
npm.cmd run build
npm.cmd run test:ui
cd ..\..
node scripts\inspect-ui.mjs
```

浏览器测试需要本机 Chrome，使用 18502 端口及临时来源；截图脚本使用 18503 端口的独立公开测试数据。它不会扫描或拍摄真实知识库。创建、编辑、移动、删除和恢复测试均操作临时文件。

限制：重复内容的移动可能需要手动关联；阅读位置按相对进度恢复，原文大幅改动后位置可能变化；有外部依赖的 SVG 会被隔离策略阻止。Mermaid 是浏览器端渲染，大型图形可能需要数秒。

## 项目文档

- [目录结构与文件职责](doc/目录结构.md)
- [系统架构、数据库、渲染、阅读交互与安全原理](doc/项目框架.md)
