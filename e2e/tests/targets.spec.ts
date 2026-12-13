import { expect, expectStatus, test } from "../support/fixtures";

test.describe("POST /targets", () => {
  test("adds a target and returns its id and url", async ({ uptimer, site }) => {
    const url = site.url();
    const res = await uptimer.addTarget(url);
    await expectStatus(res, 201);

    const body = await res.json();
    expect(body).toEqual({ id: expect.any(Number), url });
    expect(body.id).toBeGreaterThan(0);
  });

  test("the new target appears in GET /targets", async ({ uptimer, site }) => {
    const url = site.url();
    const id = await uptimer.createTarget(url);

    const targets = await (await uptimer.listTargets()).json();
    expect(targets).toContainEqual(expect.objectContaining({ id, url }));
  });

  test("ids are unique and increasing", async ({ uptimer, site }) => {
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(await uptimer.createTarget(site.url()));
    expect(new Set(ids).size).toBe(3);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
  });

  test("handles concurrent creates without errors", async ({ uptimer, site }) => {
    const urls = Array.from({ length: 50 }, () => site.url());
    const results = await Promise.all(urls.map((u) => uptimer.addTarget(u)));
    const failures = await Promise.all(results.filter((r) => r.status() !== 201).map((r) => r.text()));
    expect(failures).toEqual([]);
  });

  const invalid: [string, unknown, string][] = [
    ["an empty url", "", "url is required"],
    ["a missing url", undefined, "url is required"],
    ["an ftp url", "ftp://example.com", "url must be an absolute http or https URL with a host"],
    ["a bare hostname", "example.com", "url must be an absolute http or https URL with a host"],
  ];
  for (const [name, url, error] of invalid) {
    test(`rejects ${name} with 400`, async ({ uptimer }) => {
      const res = await uptimer.addTarget(url);
      await expectStatus(res, 400);
      expect(await res.json()).toEqual({ error });
    });
  }

  test("rejects a body that is not JSON", async ({ uptimer }) => {
    const res = await uptimer.request.post("/targets", { data: "url=https://example.com", headers: { "Content-Type": "text/plain" } });
    await expectStatus(res, 400);
    expect(await res.json()).toEqual({ error: "invalid JSON body" });
  });

  test("a database error never leaks into the response", async ({ uptimer, site }) => {
    const url = site.url();
    await uptimer.createTarget(url);
    expect(await (await uptimer.addTarget(url)).text()).not.toMatch(/constraint|sqlite|SQL/i);
  });

  test("rejects a url field of the wrong type", async ({ uptimer }) => {
    await expectStatus(await uptimer.addTarget(12345), 400);
  });

  for (const url of ["httpfoo", "http://", "https://", "http:/missing-slash", "javascript://x"]) {
    test(`rejects the malformed url "${url}"`, async ({ uptimer }) => {
      await expectStatus(await uptimer.addTarget(url), 400);
    });
  }

  test("answers a duplicate url with 409 Conflict and no database internals", async ({ uptimer, site }) => {
    const url = site.url();
    await uptimer.createTarget(url);

    const res = await uptimer.addTarget(url);
    await expectStatus(res, 409);
    expect(await res.json()).toEqual({ error: "target already exists" });
  });
});

test.describe("GET /targets", () => {
  test("uses the same lowercase field names as POST /targets", async ({ uptimer, site }) => {
    const id = await uptimer.createTarget(site.url());
    const targets = await (await uptimer.listTargets()).json();
    expect(targets.find((t: { id: number }) => t.id === id)).toEqual(
      expect.objectContaining({ id, url: expect.any(String), created_at: expect.any(String) }),
    );
  });

  test("reports a valid creation timestamp", async ({ uptimer, site }) => {
    const before = Date.now();
    const id = await uptimer.createTarget(site.url());
    const target = (await (await uptimer.listTargets()).json()).find((t: { id: number }) => t.id === id);

    const created = Date.parse(target.created_at);
    expect(created).toBeGreaterThanOrEqual(before - 2_000);
    expect(created).toBeLessThanOrEqual(Date.now() + 2_000);
  });
});

test.describe("routing", () => {
  test("an unsupported method on /targets returns 405", async ({ uptimer }) => {
    const res = await uptimer.request.delete("/targets");
    await expectStatus(res, 405);
    expect(res.headers()["allow"]).toContain("GET");
  });

  test("an unknown path returns 404", async ({ uptimer }) => {
    await expectStatus(await uptimer.request.get("/nope"), 404);
  });
});
