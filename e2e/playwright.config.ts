import { defineConfig } from "@playwright/test";

const isCI = !!process.env.CI;

// main.go hard-codes the port.
const UPTIMER_URL = "http://localhost:8080";

export default defineConfig({
  testDir: "./tests",
  // One test at a time: uptimer's SQLite setup fails concurrent writes (BUG-06),
  // and only the dedicated stress test should exercise that.
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [["github"], ["html", { open: "never" }], ["junit", { outputFile: "test-results/junit.xml" }]]
    : [["list"], ["html", { open: "never" }]],
  use: { baseURL: UPTIMER_URL },

  webServer: {
    command: "bash scripts/start-uptimer.sh",
    url: `${UPTIMER_URL}/targets`,
    // Never reuse: a running dev instance would carry its own data into the tests.
    reuseExistingServer: false,
    timeout: 120_000, // includes `go build`
    stdout: "ignore",
    stderr: "pipe",
  },

  projects: [
    // Runs first, against the empty database the server starts with.
    { name: "fresh-db", testMatch: /fresh-db\.spec\.ts/ },
    { name: "api", testIgnore: /fresh-db\.spec\.ts|scheduler\.spec\.ts/, dependencies: ["fresh-db"] },
    // Waits for real scheduler ticks (every 30 s), so it gets a longer timeout.
    { name: "scheduler", testMatch: /scheduler\.spec\.ts/, dependencies: ["fresh-db"], timeout: 75_000 },
  ],
});
