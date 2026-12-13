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
    expect(targets).toContainEqual(expect.objectContaining({ ID: id, URL: url }));
  });

  test("ids are unique and increasing", async ({ uptimer, site }) => {
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push(await uptimer.createTarget(site.url()));
    expect(new Set(ids).size).toBe(3);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
  });

  test("handles concurrent creates without errors @known-bug", async ({ uptimer, site }) => {
    test.fail(true, "BUG-06: concurrent writes hit 'database is locked (SQLITE_BUSY)' and return 500; SQLite has no busy_timeout or WAL mode");
    const urls = Array.from({ length: 50 }, () => site.url());
    const results = await Promise.all(urls.map((u) => uptimer.addTarget(u)));
    const failures = await Promise.all(results.filter((r) => r.status() !== 201).map((r) => r.text()));
    expect(failures).toEqual([]);
  });

  const invalid: [string, unknown, string][] = [
    ["an empty url", "", "url is required"],
    ["a missing url", undefined, "url is required"],
    ["an ftp url", "ftp://example.com", "url must start with http or https"],
    ["a bare hostname", "example.com", "url must start with http or https"],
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

  test("rejects a url field of the wrong type", async ({ uptimer }) => {
    await expectStatus(await uptimer.addTarget(12345), 400);
  });

  for (const url of ["httpfoo", "http://", "https://"]) {
    test(`rejects the malformed url "${url}" @known-bug`, async ({ uptimer }) => {
      test.fail(true, "BUG-02: validation only checks the 'http' prefix, so malformed URLs are stored and checked forever");
      await expectStatus(await uptimer.addTarget(url), 400);
    });
  }

  test("answers a duplicate url with 409 Conflict and no database internals @known-bug", async ({ uptimer, site }) => {
    test.fail(true, "BUG-03: a duplicate returns 500 and leaks the raw SQLite error ('UNIQUE constraint failed: targets.url')");
    const url = site.url();
    await uptimer.createTarget(url);

    const res = await uptimer.addTarget(url);
    expect(await res.text()).not.toMatch(/constraint|sqlite/i);
    await expectStatus(res, 409);
  });
});

test.describe("GET /targets", () => {
  test("uses the same lowercase field names as POST /targets @known-bug", async ({ uptimer, site }) => {
    test.fail(true, "BUG-04: the list serialises Go field names (ID, URL, CreatedAt) while POST returns id/url");
    const id = await uptimer.createTarget(site.url());
    const targets = await (await uptimer.listTargets()).json();
    expect(targets.find((t: { ID: number }) => t.ID === id)).toEqual(
      expect.objectContaining({ id, url: expect.any(String), created_at: expect.any(String) }),
    );
  });

  test("reports a valid creation timestamp", async ({ uptimer, site }) => {
    const before = Date.now();
    const id = await uptimer.createTarget(site.url());
    const target = (await (await uptimer.listTargets()).json()).find((t: { ID: number }) => t.ID === id);

    const created = Date.parse(target.CreatedAt);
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
