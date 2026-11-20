---
name: OpenAPI path and query parameter naming
description: Orval export ambiguity when a resource operation has both path and query parameters.
---

Adding query parameters to an operation that already has path parameters can make Orval generate a TypeScript query-input alias with the same exported name as its runtime path validator.

**Why:** the Zod package re-exports generated runtime schemas and generated TypeScript types. Both generators can use the same operation-derived `*Params` name; valid OpenAPI can therefore fail the library build with an ambiguous export.

**How to apply:** resolve the ambiguity explicitly in the handwritten barrel, retaining the runtime path validator under its existing name. Do not edit generated files or remove runtime validation. Regenerate from the specification and run shared-library type checks before checking artifact packages.
