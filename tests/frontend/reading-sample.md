# 知识管理验收文档

这是一份专门用于测试和公开截图的 Markdown 示例，不包含个人笔记。中文知识与 English typography、FPGA AXI DMA 可以混合检索。

## 代码与纯文本

代码使用随主题变化的背景和语法颜色。行内代码 `const value = 42` 与正文保持清晰层次。

```python
def summarize(values: list[int]) -> dict:
    # 保留中文注释和原始缩进
    total = sum(values)
    return {"总数": total, "平均值": total / len(values)}
```

```
KnowledgeManager/
├── app/
│   ├── backend/    FastAPI
│   └── frontend/   React
└── data/           SQLite

+----------+        +----------+
|  source  | -----> |  index   |
+----------+        +----------+
Literal math in code: $value$ \(x\) \[y\]
```

```text
这一行用于验证横向滚动：ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789_ABCDEFGHIJKLMNOPQRSTUVWXYZ_0123456789
```

## 表格、任务和公式

> ```text
> quoted math \(a+b\) $$literal$$
> ```

- 引用和列表中的代码也保留原样：
  ```text
  nested math \[x+y\] $literal$
  ```

| 功能 | 状态 |
| --- | --- |
| 渲染 | 正常 |
| 深浅主题 | 正常 |

- [x] 已完成
- [ ] 待完成

行内公式 $E=mc^2$，括号分隔公式 \(a^2+b^2=c^2\)。

Literal unmatched: \[not math

$$\int_0^1 x^2\,dx = \frac{1}{3}$$

\[\sum_{i=1}^{n} i = \frac{n(n+1)}{2}\]

$$
\begin{bmatrix} a & b \\ c & d \end{bmatrix}
\begin{pmatrix} x_1 \\ x_2 \end{pmatrix}
$$

$$
\begin{aligned}
 f(x) &= x^2 + 2x + 1 \\
      &= (x+1)^2
\end{aligned}
$$

| 第一列 | 第二列 | 第三列 | 第四列 | 第五列 | 第六列 | 第七列 | 第八列 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 | Long_table_content_0123456789 |

## 图形与本地图片

```mermaid
flowchart LR
 A[扫描文件] --> B[知识索引]
 B --> C[阅读整理]
 C --> D[保存进度]
```

```mermaid
sequenceDiagram
 participant U as 用户
 participant S as 本地服务
 U->>S: 打开文档
 S-->>U: 正文与阅读进度
```

```mermaid
stateDiagram-v2
 [*] --> Pending
 Pending --> Included: 收录
 Pending --> Ignored: 忽略
 Included --> Pending: 取消收录
```

```mermaid
erDiagram
 DOCUMENT ||--o{ DOCUMENT_TAG : has
 TAG ||--o{ DOCUMENT_TAG : labels
```

```mermaid
classDiagram
 class Document {
   +String title
   +read()
 }
 class Library {
   +scan()
 }
 Library --> Document
```

```mermaid
gantt
 title 阅读示例
 dateFormat YYYY-MM-DD
 section 学习
 阅读 :a1, 2026-01-01, 2d
 整理 :after a1, 1d
```

![中文图片](图片 测试.png)

![JPG图片](中文%20示例.jpg)

![SVG图片](安全%20图.svg)

[跨项目跳转](../FYP/另一篇.markdown)

## 渲染失败与安全

以下为特意保留的错误图形，应该显示错误提示并能查看源码：

```mermaid
flowchart LR
  A[broken -->
```

<script>window.__unsafe=true</script>
<img src=x onerror="window.__unsafe=true">

## 标题 **格式** 与重复锚点

引用、列表与强调用于验证日常阅读：

> 学习与整理是持续的过程。
> 此处只是公开测试内容。

1. 阅读并筛选。
2. 添加分类与标签。
   - 保存管理信息。
   - 恢复阅读位置。

---
