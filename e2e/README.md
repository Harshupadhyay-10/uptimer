# API tests

Black-box tests for the uptimer REST API, written with Playwright's `request` API. They build and run the real Go binary, point it at a small local website the tests control, and check what comes back over HTTP.

**43 tests, about 30 seconds, run in parallel.** They run on every push and pull request in [GitHub Actions](../.github/workflows/e2e.yml), after `go vet` and `go test`.

## Run it

```bash
cd e2e
npm ci
npm test                  # everything, including one real 30 s scheduler tick
npm run test:fast         # skip the scheduler test
npm run report            # open the HTML report
```

Go 1.22+ and Node 20+ are required. Port 8080 must be free, because `main.go` hard-codes it.

## What is covered

| File                | What it checks                                                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| `fresh-db.spec.ts`  | Behaviour on an empty database. Runs first, as its own project.                                           |
| `targets.spec.ts`   | Creating and listing targets, input validation (data-driven), duplicates, concurrent writes, response shape, routing (405/404) |
| `checks.spec.ts`    | Live checks against healthy, failing (404/500/503), redirecting, slow and unreachable sites; the 5 s timeout; history ordering, isolation and the 20-entry limit |
| `scheduler.spec.ts` | The background scheduler records a check on its own within one 30 s tick                                 |

## How it is built

- **Real binary, clean state.** `scripts/start-uptimer.sh` builds the app and runs it in a scratch folder, so every run starts with an empty `uptimer.db`. The repo's own database is never touched.
- **Controlled target site.** `support/stub-site.ts` is a local HTTP server, shared by each worker as a fixture. It returns any status code on demand, plus slow responses and redirects. It also counts hits, so a test can prove that uptimer really made the request. Nothing depends on the public internet.
- **Typed API client** (`support/fixtures.ts`). Every status assertion prints the response body when it fails.
- **Project dependencies** order the empty-database tests before everything else.
- **Polling assertions** (`expect.poll`) wait for the background scheduler, with no fixed sleeps.

## Bugs found

All 6 bugs below are **fixed**, and each issue was closed by the fix PR. Their tests now run as ordinary regression tests. Because BUG-06 is fixed, the suite now runs in parallel; it used to need a single worker.

| ID     | Severity | Bug                                                                                                                          |
| ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| [BUG-01](https://github.com/Harshupadhyay-10/uptimer/issues/2) | Medium   | Empty lists come back as `null`, not `[]`: `GET /targets` on a new database, and history for a target that has no checks yet. |
| [BUG-02](https://github.com/Harshupadhyay-10/uptimer/issues/3) | Medium   | URL validation only checks for the `http` prefix, so `httpfoo`, `http://` and `https://` are accepted and then checked forever. |
| [BUG-03](https://github.com/Harshupadhyay-10/uptimer/issues/4) | Medium   | Adding a duplicate URL returns 500 and leaks the raw SQLite error (`UNIQUE constraint failed: targets.url`), not 409.          |
| [BUG-04](https://github.com/Harshupadhyay-10/uptimer/issues/5) | Low      | `GET /targets` and history use Go field names (`ID`, `URL`, `CreatedAt`), but `POST /targets` returns `id`/`url`.             |
| [BUG-05](https://github.com/Harshupadhyay-10/uptimer/issues/6) | Low      | `GET /targets/{id}/history` for a target that does not exist returns 200 with `null`, not 404.                               |
| [BUG-06](https://github.com/Harshupadhyay-10/uptimer/issues/7) | High     | Concurrent writes fail with `database is locked (SQLITE_BUSY)` and return 500. The database has no `busy_timeout`, no WAL mode and no connection limit. A scheduler tick that runs during API traffic can drop check results. |

Found by reading the code, and also fixed:

- **Graceful shutdown.** `main.go` now uses `http.Server.Shutdown`, so in-flight requests finish and the deferred `sched.Stop()` / `store.Close()` run.
- **Server errors are logged as DOWN.** The scheduler now logs 5xx responses as `DOWN`, not `UP`.
- **`uptimer.db` is no longer committed.** `*.db` files are git-ignored.
