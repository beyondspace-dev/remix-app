---
"@remixapp/create": patch
---

Suggest `context` as an auto-import in new projects from every template, and `reactive` and `componentScope` in new Svelte projects, before any file imports them. To get the same in an existing project, add `@remixapp/sdk/context` and, for Svelte, `@remixapp/sdk/svelte` to `types` in `tsconfig.json`.
