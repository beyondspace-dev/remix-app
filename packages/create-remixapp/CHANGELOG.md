# @remixapp/create

## 0.7.0

### Minor Changes

- 4a8cb31: Check and complete constant names and `resources/` paths in the editor. `remix-cli dev`, `build` and the new `types` command write the types to `.remix/types.d.ts`. New projects use them already. In an existing project, add `.remix/types.d.ts` to `include` in `tsconfig.json`, and run `remix-cli types` before type checks in CI. Set `types` in `remix.config.ts` to `false`, or to an object with `constants` or `resources`, to turn them off.

  Let CSS refer to files under `resources/` with a relative path or `$resources/`. Built CSS uses the packaged file without inlining or copying it, and a missing file fails the build.

  Stop injecting component CSS from JavaScript in new Svelte projects, so `<style>` can refer to `resources/` too. To do the same in an existing project, remove `compilerOptions: { css: "injected" }` from `remix.config.ts`.

### Patch Changes

- a771441: Suggest `context` as an auto-import in new projects from every template, and `reactive` and `componentScope` in new Svelte projects, before any file imports them. To get the same in an existing project, add `@remixapp/sdk/context` and, for Svelte, `@remixapp/sdk/svelte` to `types` in `tsconfig.json`.

## 0.6.0

## 0.5.0

### Minor Changes

- 585c302: Run every project mount in its own iframe document on both the Android Host and the dev server. Resetting a project now discards its listeners, timers, module state and browser resources, and projects may use `document`, `window` and `document.body` directly.

  Block and report `context` calls made after a project has stopped, and release native listeners that previously kept every past mount in memory.

  Handle `screen.keyboard.adjust` natively and remove `screen.keyboard.nativeAdjust`.

- 8005178: Support standalone npm project creation on Windows and package Desktop Manager with a matching Android Host.

  Add runtime API 6 with managed device telemetry and commands, sessions, scoped storage, audio and browser simulation. Verify project startup after ADB installation, protect operator access and restore the previous project on failed replacement.

- 953d66c: Add `@remixapp/sdk/context`, which exports the context of the running project so any module can import it. `mount(container, context)` still receives the same object.

  Enter the initial state of a flow after the project is mounted, so flows can be defined at the top level of a module.

## 0.4.0

## 0.3.1

## 0.3.0

## 0.2.0

### Minor Changes

- Add native MQTT, namespaced events, the shared action contract, and paused-Activity native event rules.
