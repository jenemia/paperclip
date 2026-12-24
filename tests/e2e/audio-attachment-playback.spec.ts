import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";

async function json(response: APIResponse) {
  expect(response.ok(), `${response.status()}: ${await response.text()}`).toBe(true);
  return response.json();
}

/** A quiet mono 8 kHz, 16-bit tone. */
function toneWav(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds * 2);
  for (let i = 0; i < rate * seconds; i += 1) data.writeInt16LE(Math.round(1000 * Math.sin((i * 2 * Math.PI * 440) / rate)), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

for (const mobile of [false, true]) {
  test(`audio links in a comment play in place without a download (mobile=${mobile})`, async ({ page, request }, testInfo) => {
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 });
    await page.addInitScript(() => localStorage.setItem("paperclip-ui-locale", "en"));
    const company = await json(await request.post("/api/companies", { data: { name: `Audio playback ${randomUUID()}` } }));
    const issue = await json(await request.post(`/api/companies/${company.id}/issues`, {
      data: { title: "Listen to sounds", status: "backlog", assigneeAgentId: null, assigneeUserId: null },
    }));
    const upload = async (name: string, seconds: number) => json(await request.post(`/api/companies/${company.id}/issues/${issue.id}/attachments`, {
      multipart: { file: { name, mimeType: "audio/wav", buffer: toneWav(seconds) } },
    }));
    const theme = await upload("theme.wav", 60);
    const cry = await upload("cry.wav", 20);
    await json(await request.post(`/api/issues/${issue.id}/comments`, {
      data: { body: `| Name | Where | Listen |\n|---|---|---|\n| theme | Title screen | [Listen](${theme.contentPath}) |\n| cry | Baby cries | [Listen](${cry.contentPath}) |` },
    }));

    let downloads = 0;
    page.on("download", () => { downloads += 1; });
    await page.goto(`/${company.issuePrefix}/issues/${issue.identifier}`);
    const table = page.getByRole("region", { name: "Scrollable table" });
    await expect(table.getByRole("button", { name: "Play theme.wav" })).toBeVisible();

    const currentTime = (index: number) => table.locator("audio").nth(index).evaluate((audio: HTMLAudioElement) => audio.currentTime);
    await table.getByRole("button", { name: "Play theme.wav" }).click();
    await expect(table.getByRole("button", { name: "Pause theme.wav" })).toBeVisible();
    await expect.poll(() => currentTime(0)).toBeGreaterThan(0);
    await expect(table.getByText("/ 1:00")).toBeVisible();

    await table.getByRole("slider", { name: "Seek theme.wav" }).fill("40");
    await expect.poll(() => currentTime(0)).toBeGreaterThanOrEqual(40);
    await page.screenshot({ path: testInfo.outputPath("playing.png") });

    await table.getByRole("button", { name: "Play cry.wav" }).click();
    await expect(table.getByRole("button", { name: "Pause cry.wav" })).toBeVisible();
    await expect(table.getByRole("button", { name: "Play theme.wav" })).toBeVisible();
    await expect.poll(() => currentTime(1)).toBeGreaterThan(0);

    // Opened directly, the address plays in the browser as well.
    const direct = await request.get(theme.contentPath);
    expect(direct.headers()["content-disposition"]).toMatch(/^inline;/);
    expect(downloads).toBe(0);
    expect(page.context().pages()).toHaveLength(1);
  });
}
