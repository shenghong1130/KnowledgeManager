import {
  test,
  expect,
} from "../../app/frontend/node_modules/@playwright/test/index.mjs";
import { mkdir, rename, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";

test("侧栏树：独立箭头、状态恢复、空分类、统一来源树、主题与管理入口", async ({
  page,
  request,
  browser,
  context,
}) => {
  test.setTimeout(90000);
  const health = await (await request.get("/api/health")).json();
  expect(health.instance).toContain("km-ui-");
  const taxonomy = await (await request.get("/api/taxonomy")).json();
  const parent = taxonomy.categories.find(
    (c: any) => c.parent_id === null && c.name.startsWith("FPGA"),
  );
  const empty = taxonomy.categories.find(
    (c: any) => c.parent_id === null && c.name === "模拟电路",
  );
  const documents = (await (await request.get("/api/documents")).json()).items;
  const originals = await Promise.all(
    documents.map(async (d: any) =>
      (await request.get("/api/documents/" + d.id)).json(),
    ),
  );
  const software = originals.find((d: any) => d.source === "program");
  expect(software.absolute_path).toContain("km-ui-");
  const folder = join(dirname(software.absolute_path), "侧栏树测试目录");
  const moved = join(folder, software.filename);
  const created: number[] = [];
  const longName = "用于验证中文名称省略显示与完整悬停提示的非常长分类名称";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let wasMoved = false;
  try {
    for (const name of [longName, "开发工具与流程", "空二级分类"]) {
      const response = await request.post("/api/taxonomy/categories", {
        data: { name, parent_id: parent.id, position: created.length },
      });
      expect(response.ok()).toBeTruthy();
      created.push((await response.json()).id);
    }
    for (const [index, doc] of originals.slice(0, 2).entries()) {
      await request.patch("/api/documents/" + doc.id, {
        data: {
          category_ids: [
            ...doc.categories.map((c: any) => c.id),
            created[index],
          ],
        },
      });
    }
    await mkdir(folder);
    await rename(software.absolute_path, moved);
    wasMoved = true;
    await request.post("/api/scan");
    await page.goto("/");
    const tree = page.getByRole("tree", { name: "知识分类", exact: true });
    const row = (id: number) =>
      tree.locator(`[role="treeitem"][data-node-key="${id}"]`);
    const label = (name: string) =>
      tree.getByRole("button", { name, exact: true });
    await expect(label(parent.name)).toBeVisible();
    await expect(label(longName)).toBeVisible();
    await expect(label(empty.name)).toHaveCount(0);
    await expect(label("空二级分类")).toHaveCount(0);
    await expect(tree.getByText("子分类", { exact: true })).toHaveCount(0);
    await label(parent.name).click();
    await expect(page.locator(".doc-card")).toHaveCount(2);
    await expect(row(parent.id)).toHaveAttribute("aria-selected", "true");
    await tree
      .getByRole("button", { name: "折叠 " + parent.name, exact: true })
      .click();
    await expect(row(parent.id)).toHaveAttribute("aria-expanded", "false");
    await expect(row(parent.id)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".list-heading h1")).toContainText(parent.name);
    await expect(page.locator(".doc-card")).toHaveCount(2);
    await expect(label(longName)).toHaveCount(0);
    await page.getByTitle("展开全部分类", { exact: true }).click();
    await expect(label(longName)).toBeVisible();
    await page.getByTitle("折叠全部分类", { exact: true }).click();
    await expect(row(parent.id)).toHaveAttribute("aria-expanded", "false");
    await page.getByTitle("显示空分类", { exact: true }).click();
    await expect(label(empty.name)).toBeVisible();
    await expect(label(empty.name).locator(".tree-count")).toHaveCount(0);
    await expect(row(empty.id).locator(".tree-toggle")).toHaveCount(0);
    await expect(row(empty.id).locator(".tree-toggle-space")).toHaveCount(1);
    await page.reload();
    await expect(label(empty.name)).toBeVisible();
    await expect(row(parent.id)).toHaveAttribute("aria-expanded", "false");
    await label(parent.name).focus();
    await page.keyboard.press("ArrowRight");
    await expect(row(parent.id)).toHaveAttribute("aria-expanded", "true");
    await label(longName).click();
    await expect(row(created[0])).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".doc-card")).toHaveCount(1);
    await expect(label(longName)).toHaveAttribute("title", longName);
    expect(
      await label(longName)
        .locator(".tree-name")
        .evaluate((e) => getComputedStyle(e).textOverflow),
    ).toBe("ellipsis");
    expect(
      await label(longName)
        .locator(".tree-name")
        .evaluate((e) => e.scrollWidth > e.clientWidth),
    ).toBeTruthy();
    const parentBox = await row(parent.id)
      .locator(":scope > .tree-row")
      .boundingBox();
    const childBox = await row(created[0])
      .locator(":scope > .tree-row")
      .boundingBox();
    expect(childBox!.height).toBe(32);
    expect(childBox!.x - parentBox!.x).toBe(20);
    expect(await row(created[0]).locator(".tree-children").count()).toBe(0);
    const active = row(created[0]).locator(".tree-row").first();
    const lightBackground = await active.evaluate(
      (e) => getComputedStyle(e).backgroundColor,
    );
    await page.getByTitle("切换主题").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(
      await active.evaluate((e) => getComputedStyle(e).backgroundColor),
    ).not.toBe(lightBackground);
    await page.getByTitle("切换主题").click();
    await label(longName).click({ button: "right" });
    await expect(page.getByRole("dialog")).toContainText(
      "分类、标签与文档类型",
    );
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "修改", exact: true })
        .first(),
    ).toBeVisible();
    await page.getByLabel("关闭", { exact: true }).click();
    await page.getByTitle("隐藏空分类", { exact: true }).click();
    await expect(label(empty.name)).toHaveCount(0);
    // A non-empty descendant keeps its root visible even if a stale root count is zero.
    await page.route("**/api/taxonomy", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.categories.find((c: any) => c.id === parent.id).count = 0;
      await route.fulfill({ response, json: data });
    });
    await page.reload();
    await expect(label(parent.name)).toBeVisible();
    await expect(label(longName)).toBeVisible();
    await page.unroute("**/api/taxonomy");
    const sourceTree = page.getByRole("tree", {
      name: "项目来源",
      exact: true,
    });
    await sourceTree
      .getByRole("button", { name: "program", exact: true })
      .click();
    await expect(
      sourceTree.locator('[data-node-key="root:program"]'),
    ).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".doc-card")).toHaveCount(1);
    await sourceTree
      .getByRole("button", { name: "展开 program", exact: true })
      .click();
    await sourceTree
      .getByRole("button", { name: "展开 侧栏树测试目录", exact: true })
      .click();
    await expect(
      sourceTree.getByRole("button", { name: software.filename, exact: true }),
    ).toBeVisible();
    await sourceTree
      .getByRole("button", { name: "侧栏树测试目录", exact: true })
      .click();
    await expect(sourceTree.locator('[aria-selected="true"]')).toHaveAttribute(
      "data-node-key",
      "folder:program/侧栏树测试目录",
    );
    await expect(page.locator(".doc-card")).toHaveCount(1);
    const sourceBox = await sourceTree
      .locator(".tree-row")
      .first()
      .boundingBox();
    expect(sourceBox!.height).toBe(32);
    await page.reload();
    await expect(
      sourceTree.getByRole("button", { name: software.filename, exact: true }),
    ).toBeVisible();
    await expect(label(empty.name)).toHaveCount(0);
    // Recreate the browser context from its saved origin storage, rather than React memory.
    const restored = await browser.newContext({
      storageState: await context.storageState(),
    });
    try {
      const fresh = await restored.newPage();
      await fresh.goto("http://127.0.0.1:18502/");
      await expect(
        fresh
          .getByRole("tree", { name: "项目来源" })
          .getByRole("button", { name: software.filename, exact: true }),
      ).toBeVisible();
      await expect(
        fresh
          .getByRole("tree", { name: "知识分类" })
          .getByRole("button", { name: empty.name, exact: true }),
      ).toHaveCount(0);
    } finally {
      await restored.close();
    }
    const after = (await (await request.get("/api/documents")).json()).items;
    for (const before of originals) {
      const current = after.find((d: any) => d.id === before.id);
      for (const key of ["status", "favorite", "tags", "last_read", "position"])
        expect(current[key]).toEqual(before[key]);
    }
    expect(errors).toEqual([]);
  } finally {
    for (const doc of originals)
      await request.patch("/api/documents/" + doc.id, {
        data: { category_ids: doc.categories.map((c: any) => c.id) },
      });
    for (const id of created)
      await request.delete("/api/taxonomy/categories/" + id);
    if (wasMoved) await rename(moved, software.absolute_path);
    await rmdir(folder).catch(() => {});
    await request.post("/api/scan");
  }
});
