import assert from "node:assert/strict";
import test from "node:test";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { TrafficEvidenceHour, TrafficEvidenceBytes } from "@komari/proto/komari/metrics/v1/metrics_pb";
import { attributedBytes, billingDayBounds, coverageNeedsAttention, evidenceByteLabel, evidenceFresh, evidenceBytes, hourBuckets, observedBillingDay, observedTotals, trafficChartBuckets, trafficHealth } from "../src/utils/trafficEvidence.ts";
import { systemExchangeTotals } from "../src/utils/localExchanges.ts";
import { containerPathRows } from "../src/utils/containerPaths.ts";

const now = Date.parse("2026-11-28T12:12:00Z") / 1_000;
const octets = (rxBytes = 0n, txBytes = 0n): TrafficEvidenceBytes => ({ $typeName: "komari.metrics.v1.TrafficEvidenceBytes", rxBytes, txBytes });
const hour = (fields: Partial<TrafficEvidenceHour> = {}): TrafficEvidenceHour => ({
  $typeName: "komari.metrics.v1.TrafficEvidenceHour",
  services: {}, attributedServices: {}, workloads: {}, segmentId: "", partial: false,
  socketProgramState: "", socketPrograms: [],
  localTcpState: "", localUnixState: "", localExchanges: [], otherLocalExchangeBytes: 0n,
  containerPathState: "", containerPaths: [], ...fields,
});
const row = hour({
  $typeName: "komari.metrics.v1.TrafficEvidenceHour",
  hourUtc: timestampFromDate(new Date("2026-11-28T12:00:00Z")),
  observed: octets(71_172_788n, 80_590_468n),
  coverage: { $typeName: "komari.metrics.v1.TrafficEvidenceCoverage", sampler: "ebpf", interfaceName: "eth0",
    coveredSeconds: 60, attributionSources: ["xray"], observationScope: "interface_ip",
    issues: ["sample_gap", "unmatched_ip"], latestIssues: ["unmatched_ip"], unmatchedIpBytes: 872n, invalidIpBytes: 0n, workloadState: "" },
  services: { xray: octets(88_000_000n) },
  unexplained: octets(1n),
  attributedServices: {},
  segmentId: "",
  workloads: {},
  partial: true,
});

test("optional detail limits do not change fresh interface monitoring status", () => {
  const optional = hour({ ...row, socketProgramState: "partial", localUnixState: "unavailable" });
  const status = { online: true, monitoring: true, iface: "eth0", coverage: optional.coverage,
    through: now - 35, received: now - 10, now };
  assert.equal(trafficHealth(status), "fresh");
  assert.equal(trafficHealth({ ...status, iface: "eth1" }), "degraded");
  assert.equal(trafficHealth({ ...status, through: now - 151 }), "stale");
});

test("system exchange totals preserve directions and do not double-count listed edges", () => {
  const h = (summary: boolean) => hour({
    systemExchangeTotals: summary ? { $typeName: "komari.metrics.v1.TrafficSystemExchangeTotals", external: octets(21n, 30n), internalBytes: 99n, incomplete: false } : undefined,
    localExchanges: [
      { sourceWorkload: "init.scope", targetWorkload: "app.service", transport: "unix" as const, bytes: 3n },
      { sourceWorkload: "app.service", targetWorkload: "init.scope", transport: "unix" as const, bytes: 5n },
      { sourceWorkload: "dbus.service", targetWorkload: "init.scope", transport: "unix" as const, bytes: 7n },
    ].map(edge => ({$typeName: "komari.metrics.v1.TrafficLocalExchange" as const, ...edge})),
  });
  assert.deepEqual(systemExchangeTotals([h(true), h(false)]),
    { rx: 26n, tx: 33n, internal: 106n, measured: 1, seen: true, complete: false });
  assert.equal(systemExchangeTotals([h(true)]).complete, true);
});

test("matching container endpoint views appear once and uneven observations remain separate", () => {
  const h = (ar: bigint, br: bigint) => hour({ containerPathState: "healthy", containerPaths: [
    { containerId: "a", displayName: "web", path: "container_peer", peerWorkload: "b", bytes: octets(ar, 5n) },
    { containerId: "b", displayName: "db", path: "container_peer", peerWorkload: "a", bytes: octets(5n, br) },
  ].map(path => ({$typeName: "komari.metrics.v1.TrafficContainerPath" as const, ...path})) });
  const matched = containerPathRows([h(7n, 7n)]).rows;
  assert.equal(matched.length, 1);
  assert.equal(matched[0][1].mirrored, true);
  assert.deepEqual(matched[0][1].forward, { rx: 7n, tx: 5n });
  const uneven = containerPathRows([h(6n, 5n), h(6n, 7n)]).rows;
  assert.equal(uneven[0][1].mirrored, false);
  assert.deepEqual(uneven[0][1].reverse, { rx: 10n, tx: 12n });
});

test("the current bucket renders new evidence and missing hours stay absent", () => {
  const buckets = hourBuckets([row], now, 24);
  assert.equal(buckets.length, 24);
  assert.equal(buckets.filter(({ row }) => row == null).length, 23);
  assert.equal(buckets[23].row, row);
  assert.equal(observedTotals([row]).total, 151_763_256n);
  assert.equal(evidenceByteLabel(evidenceBytes(row).rx, "en"), "67.88 MiB");
});

test("raw counters and alert residual cannot enter attribution or mark capture degraded", () => {
  assert.equal(attributedBytes(row), undefined);
  assert.equal(coverageNeedsAttention(row.coverage), false);
  assert.equal(coverageNeedsAttention({ ...row.coverage!, latestIssues: ["incomplete_slice"] }), true);
  assert.equal(attributedBytes({ ...row, coverage: undefined }), undefined);
  assert.equal(attributedBytes({ ...row, coverage: { ...row.coverage!, observationScope: "mixed" } }), undefined);
  assert.equal(evidenceFresh(now - 151, now - 1, now), false);
  assert.equal(evidenceFresh(now - 61, now - 1, now), true);
  assert.equal(evidenceFresh(now + 1, now + 1, now), true);
  assert.equal(evidenceFresh(now - 59, now - 3, now), true);
});

test("the daily card uses the ledger's midnight, includes the in-progress hour and exposes gaps", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "Asia/Kolkata";
    const start = Date.parse("2026-11-27T16:00:00Z") / 1_000;
    assert.deepEqual(billingDayBounds(start), { day: "2026-11-28", start });
    assert.equal(billingDayBounds(start - 1).day, "2026-11-27");
    const earlier = { ...row, hourUtc: timestampFromDate(new Date((start - 3_600) * 1_000)) };
    const live = { ...row, through: timestampFromDate(new Date(now * 1_000)), coverage: { ...row.coverage!, observationScope: "interface_counters" } };
    const result = observedBillingDay([earlier, live], now);
    assert.deepEqual(result.hours, [live]);
    assert.deepEqual(result.interfaces, ["eth0"]);
    assert.equal(result.netdevOnly, true);
    assert.equal(result.through, now);
    assert.equal(result.covered, 60);
    assert.ok(result.through - result.start > result.covered);
    assert.equal(result.totals.total, 151_763_256n);
    assert.equal(observedBillingDay([row], now).netdevOnly, false);
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("a seven-day chart counts the oldest hour exactly once and distinguishes zero from missing", () => {
  const endHour = Math.floor(now / 3600) * 3600;
  const shifted = (hoursAgo: number, rx: bigint) => ({
    ...row, hourUtc: timestampFromDate(new Date((endHour - hoursAgo * 3600) * 1000)), observed: octets(rx),
  });
  const input = [shifted(168, 1_000n), shifted(167, 25n), shifted(166, 10n), shifted(80, 0n), shifted(0, 5n)];
  const week = trafficChartBuckets(hourBuckets(input, now, 168), now);
  assert.equal(week.length, 7);
  assert.deepEqual(week.map((bar) => bar.hours), [2, 0, 0, 1, 0, 0, 1]);
  assert.deepEqual(week.map((bar) => bar.bytes.total), [35n, 0n, 0n, 0n, 0n, 0n, 5n]);
  assert.equal(week[0].expectedHours, 24);
  const day = trafficChartBuckets(hourBuckets(input, now, 24), now);
  assert.equal(day.length, 24);
  assert.equal(day.reduce((n, bar) => n + bar.bytes.total, 0n), 5n);
});
