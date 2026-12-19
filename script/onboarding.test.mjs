import assert from "node:assert/strict";
import test from "node:test";
import {
  GUIDE_IDS,
  GUIDE_SETTINGS_KEY,
  parseGuideState,
  selectAdminGuide,
} from "../src/components/onboarding/guideState.ts";

test("new installations and existing nodes get different first guides", () => {
  const state = parseGuideState(null);
  assert.equal(selectAdminGuide(0, state), "install");
  assert.equal(selectAdminGuide(1, state), "workbench");
  assert.equal(selectAdminGuide(2, { ...state, workbenchOpened: true }), "notifications");
});

test("stored settings ignore malformed values, duplicates and unknown guides", () => {
  const stored = Object.freeze({
    seen: Object.freeze(["terminal", "unknown", "install", "install", null]),
    workbenchOpened: "false",
  });
  assert.deepEqual(parseGuideState(stored), { seen: ["install", "terminal"], workbenchOpened: false });
  assert.deepEqual(parseGuideState({ seen: "install" }), { seen: [], workbenchOpened: false });
  assert.equal(GUIDE_SETTINGS_KEY, "_komari_onboarding_v1");
});

test("completed guides stay dismissed and terminal is never shown in admin", () => {
  const state = parseGuideState({ seen: ["workbench", "notifications"] });
  assert.equal(selectAdminGuide(1, state), "markets");
  state.seen.push("markets");
  assert.equal(selectAdminGuide(1, state), null);
  assert.equal(selectAdminGuide(0, state), "install");
  assert.equal(selectAdminGuide(0, parseGuideState({ seen: GUIDE_IDS })), null);
});
