import assert from "node:assert/strict";

// Run against Vite preview. Hold the POST across a poll, then deliver a stale GET after success.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.TEST_BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH });
try {
  const page = await browser.newPage({ reducedMotion: "reduce", serviceWorkers: "block" });
  const clients = ["A", "B", "C"].map((uuid, weight) => ({
    uuid, weight, name: `Server-${uuid}`, os: "Linux", tags: "", version: "1.7.1",
    billing_cycle: 30, price: 0, currency: "$", traffic_limit: 0, group: "", ipv4: "", ipv6: "",
  }));
  const settings = { theme: "default", sitename: "Test", plugins: [], version: "1.7.1" };
  const save = Promise.withResolvers();
  const stale = Promise.withResolvers();
  let writes = 0;
  let saved = false;
  let polls = 0;
  let failRefresh = false;
  await page.routeWebSocket("**/api/**", (ws) => ws.onMessage((data) => {
    const { id } = JSON.parse(data);
    ws.send(JSON.stringify({ jsonrpc: "2.0", id, result: { version: "1.7.1" } }));
  }));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/me") return route.fulfill({ json: { logged_in: true, username: "admin", uuid: "admin" } });
    if (path === "/api/admin/client/order") {
      writes++;
      if (writes === 2) {
        failRefresh = true;
        return route.abort();
      }
      await save.promise;
      const weights = request.postDataJSON();
      for (const client of clients) client.weight = weights[client.uuid] ?? client.weight;
      saved = true;
      return route.fulfill({ json: { status: "success" } });
    }
    if (path === "/api/admin/client/list") {
      if (failRefresh) {
        failRefresh = false;
        return route.abort();
      }
      const json = structuredClone(clients);
      if (writes && !saved && ++polls === 2) await stale.promise;
      return route.fulfill({ json });
    }
    return route.fulfill({ json: { status: "success", data: settings } });
  });

  await page.goto(new URL("/admin/servers", base).href);
  const handles = page.locator("tbody .cursor-move");
  await handles.nth(2).waitFor();
  async function moveLastToFirst() {
    const first = await handles.first().boundingBox();
    const last = await handles.last().boundingBox();
    const x = last.x + last.width / 2;
    await page.mouse.move(x, last.y + last.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, first.y + first.height / 2, { steps: 12 });
    await page.mouse.up();
  }
  const order = () => page.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => row.innerText.match(/Server-(\w)/)?.[1]).join(""));
  const list = (response) => response.url().endsWith("/api/admin/client/list");
  const refresh = () => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const rendered = () => page.evaluate(() => new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  assert.equal(await order(), "ABC");
  const post = page.waitForRequest("**/api/admin/client/order");
  await moveLastToFirst();
  assert.deepEqual((await post).postDataJSON(), { C: 0, A: 1, B: 2 });
  await rendered();
  assert.equal(await order(), "CAB", "drop must not restore the old props");

  const polled = page.waitForResponse(list);
  await refresh();
  await (await polled).finished();
  await rendered();
  assert.equal(await order(), "CAB", "poll during save must not reset the order");
  const pending = page.waitForRequest("**/api/admin/client/list");
  await refresh();
  await pending;
  const confirmed = page.waitForResponse(list);
  save.resolve();
  await (await confirmed).finished();
  const late = page.waitForResponse(list);
  stale.resolve();
  await (await late).finished();
  await rendered();
  assert.equal(await order(), "CAB", "a late poll must not undo the saved order");
  assert.equal(writes, 1);

  // Both the next write and its immediate refresh fail. A later poll must recover.
  const failed = page.waitForEvent("requestfailed", list);
  await moveLastToFirst();
  await failed;
  await page.locator('[data-sonner-toast]').first().waitFor();
  const recovered = page.waitForResponse(list);
  await refresh();
  await (await recovered).finished();
  await rendered();
  assert.equal(await order(), "CAB", "recover the last saved order after reconnecting");
  assert.equal(writes, 2);
} finally {
  await browser.close();
}
