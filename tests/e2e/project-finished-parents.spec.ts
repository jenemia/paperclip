import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

async function json(response: Awaited<ReturnType<APIRequestContext["post"]>>) {
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

async function seed(request: APIRequestContext) {
  const company = await json(await request.post("/api/companies", { data: { name: "Finished parents" } }));
  const project = await json(await request.post(`/api/companies/${company.id}/projects`, { data: { name: "Fold project" } }));
  const task = async (title: string, status: string, parentId?: string) =>
    json(await request.post(`/api/companies/${company.id}/issues`, {
      data: { title, status, projectId: project.id, ...(parentId ? { parentId } : {}) },
    }));
  const open = await task("Open parent", "backlog");
  const nested = await task("Open nested parent", "backlog", open.id);
  await task("Open grandchild", "backlog", nested.id);
  const finished = await task("Finished parent", "done");
  const finishedChild = await task("Finished child", "done", finished.id);
  const partial = await task("Partly finished parent", "done");
  await task("Still open child", "backlog", partial.id);
  return { company, project, open, nested, finished, finishedChild, partial, url: `/${company.issuePrefix}/projects/${project.id}/issues` };
}

const row = (page: Page, id: string) => page.locator(`[data-issue-row-id="${id}"]`);
const toggle = (page: Page, id: string) =>
  row(page, id).locator('button[data-slot="icon-button"]:visible').filter({ has: page.locator("svg.lucide-chevron-right") }).first();

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`the project list arrow folds and unfolds sub-tasks at ${viewport.width}px`, async ({ page, request }) => {
    const data = await seed(request);
    await page.setViewportSize(viewport);
    await page.goto(data.url);
    for (const [parent, child] of [[data.nested, "Open grandchild"], [data.open, "Open nested parent"]] as const) {
      const childLink = page.getByText(child, { exact: true });
      await expect(childLink).toBeVisible();
      // Click a few pixels off the glyph: a near miss must fold, not open the task.
      const box = (await toggle(page, parent.id).boundingBox())!;
      const rowBox = (await row(page, parent.id).boundingBox())!;
      const x = box.x + box.width / 2;
      await page.mouse.click(x, rowBox.y + 5);
      await expect(childLink).toBeHidden();
      await page.mouse.click(x, rowBox.y + rowBox.height - 5);
      await expect(childLink).toBeVisible();
      await page.mouse.click(x, box.y + box.height / 2);
      await expect(childLink).toBeHidden();
      await page.mouse.click(x, box.y + box.height / 2);
      await expect(childLink).toBeVisible();
      await expect(page).toHaveURL(/\/projects\/[^/]+\/issues$/);
    }
  });
}

test("finished parents start folded and can be archived and restored", async ({ page, request }) => {
  const data = await seed(request);
  // Finishing a task in the app also clears it from the inbox; it must stay in the project.
  const completed = await request.patch(`/api/issues/${data.finished.id}`, { data: { status: "todo" } });
  expect(completed.ok()).toBe(true);
  expect((await request.patch(`/api/issues/${data.finished.id}`, { data: { status: "done" } })).ok()).toBe(true);
  await page.goto(data.url);
  const parent = page.getByText("Finished parent", { exact: false }).first();
  const child = page.getByText("Finished child", { exact: true });
  const archiveIn = (id: string) => row(page, id).locator("[data-task-archive]");

  await expect(parent).toBeVisible();
  await expect(page.getByText("Still open child", { exact: true })).toBeVisible();
  await expect(child).toBeHidden();
  await expect(archiveIn(data.partial.id)).toHaveCount(0);
  await expect(archiveIn(data.open.id)).toHaveCount(0);
  await expect(archiveIn(data.finished.id)).toHaveCSS("opacity", "1");

  await toggle(page, data.finished.id).click();
  await expect(child).toBeVisible();
  await page.reload();
  await expect(child).toBeVisible();

  await archiveIn(data.finished.id).click();
  await expect(row(page, data.finished.id)).toHaveCount(0);
  await expect(child).toBeHidden();
  await page.reload();
  await expect(row(page, data.partial.id)).toBeVisible();
  await expect(row(page, data.finished.id)).toHaveCount(0);

  const board = page.locator('button[aria-label="Board view"], button[aria-label="보드 보기"]');
  await board.click();
  const card = (id: string) => page.locator(`[data-issue-row-details="${id}"]`);
  await expect(card(data.partial.id)).toBeVisible();
  await expect(card(data.finished.id)).toHaveCount(0);
  await expect(card(data.finishedChild.id)).toHaveCount(0);

  await page.locator('button[title="Filter"], button[title="필터"]').click();
  await page.getByText(/Show archived tasks|보관한 업무 보기/).click();
  await page.keyboard.press("Escape");
  await expect(card(data.finishedChild.id)).toBeVisible();
  await card(data.finished.id).locator("[data-task-archive]").click();
  await expect(card(data.finished.id).locator("svg.lucide-archive")).toBeVisible();

  // The task page offers the same action.
  await page.goto(`/${data.company.issuePrefix}/issues/${data.finished.identifier}`);
  const header = page.getByTestId("issue-detail-header");
  await header.getByRole("button", { name: /^(Archive|보관)$/ }).click();
  await expect(header.getByRole("button", { name: /^(Restore from archive|보관에서 복원)$/ })).toBeVisible();
  await page.goto(`/${data.company.issuePrefix}/issues/${data.partial.identifier}`);
  await expect(header).toBeVisible();
  await expect(header.getByRole("button", { name: /^(Archive|보관)$/ })).toHaveCount(0);
});
