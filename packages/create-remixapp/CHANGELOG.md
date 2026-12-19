# @remixapp/create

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
