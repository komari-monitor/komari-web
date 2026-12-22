import assert from "node:assert/strict";
import test from "node:test";
import { parseTrafficQuota, trafficQuotaInput } from "../src/utils/trafficQuota.ts";

test("provider GB and GiB quotas both use binary 1024 units", () => {
  assert.equal(parseTrafficQuota("550 GB"), 590_558_003_200);
  assert.equal(parseTrafficQuota("550 GiB"), 590_558_003_200);
  assert.equal(parseTrafficQuota("1.5 TB"), 1_649_267_441_664);
  assert.equal(parseTrafficQuota("512*2gb"), 1_099_511_627_776);
  assert.equal(parseTrafficQuota("0"), 0);
  assert.equal(parseTrafficQuota("1024"), 1024);
});
test("existing quotas retain exact bytes unless deliberately edited", () => {
  assert.equal(trafficQuotaInput(590_558_003_200), "550 GiB");
  assert.equal(trafficQuotaInput(590_826_438_656), "550.25 GiB");
  for (const bytes of [0, 1, 590_558_003_200, 131_020_000_000, 123_456_789_123]) assert.equal(parseTrafficQuota(trafficQuotaInput(bytes)), bytes);
});
test("invalid input never silently resets a quota to zero or executes code", () => {
  for (const input of ["", "GB", "-1 GB", "Infinity", "NaN", "1e20 GB", "(() => 1)() GB", "1;globalThis.x=1", "550 unknown"]) assert.equal(parseTrafficQuota(input), null, input);
});
