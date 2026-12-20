---
"@remixapp/cli": minor
"@remixapp/create": minor
"@remixapp/sdk": minor
---

Check and complete constant names and `resources/` paths in the editor. `remix-cli dev`, `build` and the new `types` command write the types to `.remix/types.d.ts`. New projects use them already. In an existing project, add `.remix/types.d.ts` to `include` in `tsconfig.json`, and run `remix-cli types` before type checks in CI. Set `types` in `remix.config.ts` to `false`, or to an object with `constants` or `resources`, to turn them off.

Let CSS refer to files under `resources/` with a relative path or `$resources/`. Built CSS uses the packaged file without inlining or copying it, and a missing file fails the build.

Stop injecting component CSS from JavaScript in new Svelte projects, so `<style>` can refer to `resources/` too. To do the same in an existing project, remove `compilerOptions: { css: "injected" }` from `remix.config.ts`.
