---
name: Artifact callback metadata
description: Runtime artifact list field aliases differ from the documented callback schema.
---

Normalize artifact metadata with `artifactId ?? id` and `artifactDir ?? dir` when consuming `listArtifacts()`.

**Why:** The runtime returned `id` and `dir` while its skill documented `artifactId` and `artifactDir`; filtering only the documented fields silently skipped presentation.

**How to apply:** Match the verified directory using either alias, then pass the resolved ID to `presentArtifact`.
