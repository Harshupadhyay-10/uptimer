import { expect, expectStatus, test } from "../support/fixtures";

test.describe("GET /targets/{id}/check", () => {
  test("checks a healthy site and reports status, latency and time", async ({ uptimer, site }) => {
    const url = site.url("/ok");
    const id = await uptimer.createTarget(url);

    const res = await uptimer.check(id);
    await expectStatus(res, 200);
    const body = await res.json();

    expect(body).toMatchObject({ url, status: 200, error: "" });
    expect(body.latency_ms).toBeGreaterThanOrEqual(0);
    expect(body.latency_ms).toBeLessThan(1_000);
    expect(Math.abs(Date.parse(body.checked_at) - Date.now())).toBeLessThan(10_000);
  });

  test("really sends a request to the target", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url("/status/204"));
    const before = site.hits.get("/status/204") ?? 0;
    await uptimer.check(id);
    expect(site.hits.get("/status/204")).toBe(before + 1);
  });

  for (const code of [404, 500, 503]) {
    test(`reports a ${code} from the target as-is`, async ({ uptimer, site }) => {
      const id = await uptimer.createTarget(site.url(`/status/${code}`));
      const body = await (await uptimer.check(id)).json();
      expect(body).toMatchObject({ status: code, error: "" });
    });
  }

  test("follows redirects and reports the final status", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url("/redirect"));
    const body = await (await uptimer.check(id)).json();
    expect(body.status).toBe(200);
  });

  test("measures latency of a slow site", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url("/slow/600"));
    const body = await (await uptimer.check(id)).json();
    expect(body.status).toBe(200);
    expect(body.latency_ms).toBeGreaterThanOrEqual(550);
  });

  test("gives up after the 5 second timeout and reports the error", async ({ uptimer, site }) => {
    test.slow();
    const id = await uptimer.createTarget(site.url("/slow/7000"));

    const started = Date.now();
    const body = await (await uptimer.check(id)).json();

    expect(Date.now() - started).toBeLessThan(6_500);
    expect(body.status).toBe(0);
    expect(body.error).toMatch(/Client\.Timeout exceeded|deadline exceeded/);
  });

  test("reports an unreachable host as an error, not a crash", async ({ uptimer }) => {
    // Port 9 (discard) is closed on CI runners and dev machines.
    const id = await uptimer.createTarget(`http://127.0.0.1:9/?t=${Date.now()}`);
    const res = await uptimer.check(id);
    await expectStatus(res, 200);
    const body = await res.json();
    expect(body.status).toBe(0);
    expect(body.error).toMatch(/connection refused/);
  });

  test("returns 404 for an unknown target", async ({ uptimer }) => {
    const res = await uptimer.check(999_999);
    await expectStatus(res, 404);
    expect(await res.json()).toEqual({ error: "target not found" });
  });

  for (const id of ["abc", "1.5"]) {
    test(`returns 400 for the non-numeric id "${id}"`, async ({ uptimer }) => {
      const res = await uptimer.check(id);
      await expectStatus(res, 400);
      expect(await res.json()).toEqual({ error: "invalid target id" });
    });
  }
});

test.describe("GET /targets/{id}/history", () => {
  test("records each check, newest first", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url());
    const first = await (await uptimer.check(id)).json();
    const second = await (await uptimer.check(id)).json();

    const res = await uptimer.history(id);
    await expectStatus(res, 200);
    const history = await res.json();

    expect(history).toHaveLength(2);
    expect(history.every((c: { TargetID: number }) => c.TargetID === id)).toBe(true);
    expect(Date.parse(history[0].CheckedAt)).toBeGreaterThanOrEqual(Date.parse(history[1].CheckedAt));
    expect(Date.parse(history[0].CheckedAt)).toBe(Date.parse(second.checked_at));
    expect(Date.parse(history[1].CheckedAt)).toBe(Date.parse(first.checked_at));
  });

  test("stores failures with their error message", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url("/status/500"));
    await uptimer.check(id);
    const [latest] = await (await uptimer.history(id)).json();
    expect(latest).toMatchObject({ StatusCode: 500, Error: "" });
  });

  test("keeps histories of different targets apart", async ({ uptimer, site }) => {
    const a = await uptimer.createTarget(site.url());
    const b = await uptimer.createTarget(site.url());
    await uptimer.check(a);
    await uptimer.check(a);
    await uptimer.check(b);

    expect(await (await uptimer.history(a)).json()).toHaveLength(2);
    expect(await (await uptimer.history(b)).json()).toHaveLength(1);
  });

  test("returns only the latest 20 checks", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url());
    for (let i = 0; i < 22; i++) await expectStatus(await uptimer.check(id), 200);

    const history = await (await uptimer.history(id)).json();
    expect(history).toHaveLength(20);
  });

  test("returns 400 for a non-numeric id", async ({ uptimer }) => {
    await expectStatus(await uptimer.history("abc"), 400);
  });

  test("returns 404 for an unknown target @known-bug", async ({ uptimer }) => {
    test.fail(true, "BUG-05: history does not check that the target exists and answers 200 with `null`");
    await expectStatus(await uptimer.history(999_999), 404);
  });

  test("returns an empty array for a target with no checks yet @known-bug", async ({ uptimer, site }) => {
    test.fail(true, "BUG-01: same nil-slice issue as the target list; the body is `null`");
    const id = await uptimer.createTarget(site.url());
    expect(await (await uptimer.history(id)).json()).toEqual([]);
  });
});
