const { test, expect } = require('@playwright/test');

test('the live bar exposes RX, TX and coverage while socket totals stay separate', async ({ page }) => {
  await page.goto('/tests/browser/fixtures/traffic.html');
  const today = page.getByText('Observed on interface today (UTC+08:00)', { exact: true }).locator('..');
  await expect(today).toContainText('eth0 · ↓ 67.71 MiB · ↑ 76.29 MiB');
  await expect(today).toContainText('600 of 72600 seconds covered');
  const bar = page.getByRole('button', { name: /144 MiB/ });
  await bar.hover();
  const detail = page.getByRole('tooltip');
  await expect(detail).toContainText('67.71 MiB');
  await expect(detail).toContainText('76.29 MiB');
  await expect(detail).toContainText(/600\s*\/\s*600/);
  await bar.click();
  await expect(bar).toHaveAttribute('aria-pressed', 'true');
  await bar.press('Escape');
  await expect(detail).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(bar).toBeFocused();
  await expect(detail).toContainText('144 MiB');
  const workload = page.getByRole('region', { name: 'Workloads', exact: true }).getByRole('row', { name: /gateway.service/ });
  await expect(workload).toContainText('65.8 MiB');
  await expect(workload).toContainText('72.48 MiB');
});

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('tapping an edge bar keeps its detail inside the chart', async ({ page }) => {
    await page.goto('/tests/browser/fixtures/traffic.html');
    const chart = page.getByRole('region', { name: /24.hour/i });
    const bar = page.getByRole('button', { name: /144 MiB/ });
    const detail = page.getByRole('tooltip');
    await bar.tap();
    await expect(detail).toContainText('144 MiB');
    const chartBounds = await chart.boundingBox();
    const detailBounds = await detail.boundingBox();
    expect(detailBounds.x).toBeGreaterThanOrEqual(chartBounds.x);
    expect(detailBounds.x + detailBounds.width).toBeLessThanOrEqual(chartBounds.x + chartBounds.width);
    await bar.tap();
    await expect(detail).toHaveCount(0);
  });
});

test('switching to seven days includes older services, missing hours and hourly details', async ({ page }) => {
  await page.goto('/tests/browser/fixtures/traffic.html');
  const workloads = page.getByRole('region', { name: 'Workloads', exact: true });
  await expect(workloads).toContainText('1 / 24 hours');
  await expect(workloads).not.toContainText('older.service');
  await page.getByRole('button', { name: '7d', exact: true }).click();
  await expect(workloads).toContainText('2 / 168 hours');
  await expect(workloads).toContainText('complete socket creator detail: 1 / 168');
  await expect(page.getByText(/Hours with full detail: TCP/)).toContainText('TCP 1 / 168, Unix 0 / 168');
  await expect(page.getByText(/Hours with confirmed paths:/)).toContainText('2 of 168 hourly buckets recorded');
  await expect(workloads.getByRole('row', { name: /older.service/ })).toContainText('3.81 MiB');
  const session = workloads.getByText('session-1.scope', {exact:true});
  await session.click();
  await expect(workloads).toContainText('curl · ↓ 500 B');
  const exchange = page.getByText('gateway.service ↔ site.service · TCP · → 900 B · ← 200 B', {exact:true});
  await expect(exchange).toBeVisible();
  await exchange.click();
  await expect(exchange.locator('..').getByRole('listitem')).toContainText('→ 900 B · ← 200 B');
  const background = page.getByText(/init.scope ↔ rescue.service/);
  await expect(background).toBeHidden();
  await page.getByText(/System communication \(1\)/).click();
  await expect(background).toBeVisible();
  await background.click();
  await expect(background.locator('..').getByRole('listitem')).toContainText('8589935552');
  await expect(page.getByText('watchtower', {exact:true})).toBeVisible();
  const chart = page.getByRole('region', { name: /24 hours per bar/ });
  await expect(chart.locator('button[aria-describedby],button[aria-label]')).toHaveCount(7);
  await expect(chart).not.toContainText('Unattributed');
  const earlier = page.locator('details').filter({ has: page.locator('summary', { hasText: 'older.service' }) });
  await earlier.locator('summary').click();
  await expect(earlier).toContainText('↓ 2.86 MiB · ↑ 976.56 KiB');
  await expect(earlier.locator('xpath=ancestor::tr')).not.toContainText('Workload accounting active');
  await page.getByRole('button', { name: '24h', exact: true }).click();
  await expect(workloads).not.toContainText('older.service');
  await expect(page.getByText('watchtower', {exact:true})).toHaveCount(0);
});
