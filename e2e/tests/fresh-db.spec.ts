import { expect, expectStatus, test } from "../support/fixtures";

// These run before anything else is created, against a brand-new uptimer.db.

test("GET /targets on an empty database returns an empty JSON array", async ({ uptimer }) => {
  const res = await uptimer.listTargets();
  await expectStatus(res, 200);
  expect(await res.json()).toEqual([]);
});

test("the API answers with a JSON content type", async ({ uptimer }) => {
  const res = await uptimer.listTargets();
  expect(res.headers()["content-type"]).toBe("application/json");
});
