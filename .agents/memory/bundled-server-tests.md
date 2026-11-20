---
name: Bundled server test environment
description: Avoid development logging transport failures in temporary standalone Node test bundles.
---

Run temporary bundled server tests with `NODE_ENV=production` when they import the shared logger.

**Why:** A bundle under `/tmp` cannot resolve the development `pino-pretty` transport and can fail before any test executes, although the application and pure tests are valid.

**How to apply:** Set this only for the standalone test command. Do not change the application's development workflow or logging configuration to fix this test-runner issue.

Preserve ES-module URL semantics when testing modules that rely on `import.meta.url`.

**Why:** Converting the runtime dependency tree into CommonJS can erase that URL and crash before the tests run. This is a test-harness failure, not evidence that the application payment flow failed.

**How to apply:** Prefer the app's existing ES-module build conventions for integration tests; do not repeatedly alter application code to accommodate a temporary bundle.

For DB-linked source tests, prefer the workspace TypeScript runner over ad hoc externalized bundles.

**Why:** Source-only workspace packages use TypeScript directory imports, while their dependencies are scoped to their own workspace. Native Node execution of a partial bundle can fail on either before any assertion runs.

**How to apply:** Use the installed scripts-workspace `tsx --test` runner with production logging for backend tests. Keep database fixtures transactional and rolled back; never change application imports merely to satisfy a temporary test bundle.
