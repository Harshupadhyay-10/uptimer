import { APIRequestContext, APIResponse, test as base, expect } from "@playwright/test";
import { StubSite } from "./stub-site";

/** Typed client over the uptimer REST API. */
export class UptimerApi {
  constructor(readonly request: APIRequestContext) {}

  addTarget(url: unknown) {
    return this.request.post("/targets", { data: { url } });
  }
  listTargets() {
    return this.request.get("/targets");
  }
  check(id: number | string) {
    return this.request.get(`/targets/${id}/check`);
  }
  history(id: number | string) {
    return this.request.get(`/targets/${id}/history`);
  }

  /** Adds a target and returns its id, failing loudly if that breaks. */
  async createTarget(url: string): Promise<number> {
    const res = await this.addTarget(url);
    await expectStatus(res, 201);
    return (await res.json()).id;
  }
}

export async function expectStatus(res: APIResponse, status: number) {
  expect(res.status(), `${res.url()} -> ${await res.text()}`).toBe(status);
}

export const test = base.extend<{ uptimer: UptimerApi }, { site: StubSite }>({
  uptimer: async ({ request }, use) => use(new UptimerApi(request)),
  site: [
    async ({}, use) => {
      const site = await new StubSite().start();
      await use(site);
      await site.stop();
    },
    { scope: "worker" },
  ],
});

export { expect };
