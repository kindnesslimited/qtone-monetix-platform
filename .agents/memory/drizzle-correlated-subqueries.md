---
name: Correlated subqueries in Drizzle
description: Single-table select rewriting can remove outer qualifiers inside nested SQL expressions.
---

Keep outer-table references explicitly qualified inside correlated SQL subqueries rather than relying on direct column interpolations in a single-table selection.

**Why:** Drizzle can remove their qualifiers while building the selection list. A nested query may then resolve the name to its own table or fail with an ambiguous-column error, even when the WHERE and ORDER BY expressions look correct.

**How to apply:** use static, trusted qualified identifiers for outer references and test the generated query against PostgreSQL, not only TypeScript. Never construct raw identifiers from request data.
