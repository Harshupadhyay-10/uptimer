import { expect, test } from "../support/fixtures";

test("the background scheduler checks new targets without being asked @slow", async ({ uptimer, site }) => {
  // The scheduler ticks every 30 s. Never call /check here: any history must come from the scheduler.
  const path = "/status/200";
  const id = await uptimer.createTarget(site.url(path));

  await expect
    .poll(async () => (await (await uptimer.history(id)).json())?.length ?? 0, {
      message: "a scheduled check should appear within one 30 s tick",
      timeout: 40_000,
      intervals: [1_000],
    })
    .toBeGreaterThanOrEqual(1);

  const [latest] = await (await uptimer.history(id)).json();
  expect(latest).toMatchObject({ target_id: id, status_code: 200, error: "" });
});
