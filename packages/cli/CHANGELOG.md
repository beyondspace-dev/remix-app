# @remixapp/cli

## 0.7.0

### Minor Changes

- 6a625cd: Add an automatic screen-off option to the development server. When it is on, the simulated screen turns off after the time set by `screen.timeout` or `context.device.screen.setTimeout()` without touches or key presses. `keepOn` and `keepAwake()` keep the screen on.
- 6adbbd2: Let a flow state take arguments. Annotate the second parameter of `enter` and pass them with `go(state, { args })`, which also enters the state again when the flow is already there. `preset` supplies the arguments for operators, `next()` and `initial`.

  Add `entry` and `expect(state)` to flows, so any module or component can read the arguments and share the scope of the current state.

  Add `is(order, state)` to flows, which compares the current state with another one in the order in which they are defined, such as `story.is(">=", "charging")`. Integer state names such as `"1"` now log a warning, because JavaScript does not keep their order.

  The type parameter of `context.flow` is now the map of arguments. Remove explicit type arguments such as `context.flow<"a" | "b">()`, which no longer compile.

  Raise the runtime API to 8. Projects built with this version need a Host of the same version or newer, so update the Host first.

- f5382a0: Add `context.images.preload()` and `unload()`. Preloaded images appear in the first frame that shows them, in `<img>` and in CSS backgrounds that use the same URL. They are kept until `unload()` or until the project stops.

  `context.images` and `context.audio` both take a path under `resources/` or the URL of an imported file.

  This needs a Host of the same version.

- 6a625cd: `nativeEvents` rules now send WebView actions to the WebView right away, even while the screen is off, instead of holding them until the Activity resumes. Add `waitForResume: true` to a rule to keep the old behavior.

  Projects that were built before this change run with the new behavior on an updated Host, because their rules have no `waitForResume`. This needs a Host of the same version.

- 4a8cb31: Check and complete constant names and `resources/` paths in the editor. `remix-cli dev`, `build` and the new `types` command write the types to `.remix/types.d.ts`. New projects use them already. In an existing project, add `.remix/types.d.ts` to `include` in `tsconfig.json`, and run `remix-cli types` before type checks in CI. Set `types` in `remix.config.ts` to `false`, or to an object with `constants` or `resources`, to turn them off.

  Let CSS refer to files under `resources/` with a relative path or `$resources/`. Built CSS uses the packaged file without inlining or copying it, and a missing file fails the build.

  Stop injecting component CSS from JavaScript in new Svelte projects, so `<style>` can refer to `resources/` too. To do the same in an existing project, remove `compilerOptions: { css: "injected" }` from `remix.config.ts`.

- 6a625cd: Add the `device:screen:on` and `device:screen:off` events, for project code and for `nativeEvents` rules. They are emitted only when the screen really turns on or off, unlike `device:status:screen`, which also reports setting changes. `held` is `true` when `keepAwake()` turns the screen back on right away.

  This needs a Host of the same version.

- 9ea40b7: Add `vibrationPattern()`, which builds a vibration pattern from text such as `"fff_ fff__ 999"`. Every character is one frame, `1` to `f` set the intensity, and `0` or `_` pause. A frame lasts 50 ms by default. Pass a number to change that, `true` to repeat the pattern, or an object with `repeat` and either `frameMs` or the `duration` of the whole pattern.

  Show the requested vibration intensity below the preview of the development server. Turn on the sound option there to hear the vibrations of the project, or open the editor to try a pattern by ear and copy its code.

### Patch Changes

- Updated dependencies [6adbbd2]
- Updated dependencies [f5382a0]
- Updated dependencies [6a625cd]
- Updated dependencies [4a8cb31]
- Updated dependencies [6a625cd]
- Updated dependencies [9ea40b7]
  - @remixapp/sdk@0.7.0

## 0.6.0

### Minor Changes

- d59e379: Keep the system bars hidden when someone swipes from a screen edge while the kiosk is locked. The project still receives the whole touch. Set `screen.blockSystemBars` to `false` to turn this off.
- d59e379: Add `componentScope()` to `@remixapp/sdk/svelte`. It returns a context limited to the calling Svelte component and releases its sounds, timers, subscriptions, commands and brightness when the component is destroyed or fails to initialise.

  Raise the runtime API to 7. Projects built with this version need a Host of the same version or newer, so update the Host first.

- d59e379: Replace the pause button of the dev page with a screen on and off button. It changes the lifecycle, `visibilitychange` and `device:status:screen` in the same order as a device, and follows `wake()` and `keepAwake()`.
- d59e379: Control devices connected over USB without a broker. Desktop Manager and the CLI offer the same commands as over a broker, also for devices that are not registered. USB is preferred while the same device is connected both ways. The Host must be updated to this version first.

### Patch Changes

- Updated dependencies [d59e379]
- Updated dependencies [d59e379]
  - @remixapp/sdk@0.6.0

## 0.5.0

### Minor Changes

- 0ee3fab: Add `screen.designWidth`, which lays out the project at a fixed width and scales it to fill the screen, so sizes from a design file can be used as they are. Add `context.device.screen.getPixelRatio()` for sizing a canvas under that scale.

  Ignore the Android font size setting, so text keeps the size written in CSS.

- cf2df43: Rearrange the dev page into device controls, a resizable project preview, and a project panel with a log. `remix-cli dev --open` now opens a separate Chrome or Edge window that turns mouse input into touch input.

  Rearrange the Host admin panel and show the Host and WebView versions.

- a63ccbe: Open the main camera that can focus when a device has several cameras on the same side, instead of the ultra wide lens the WebView may prefer. Add `context.device.camera.list()` and the `id` option of `attach()` to open a specific camera.

  Kill the WebView process when a project stops responding, so the automatic restart also recovers from an endless loop. A crashed WebView process now restarts the project instead of closing the Host.

  Send the device clock with every heartbeat and stamp Desktop Manager commands with it, so devices whose clock has drifted accept commands.

- 75912c3: Add the optional `context.flow()`, which defines a named set of states and releases the sounds, timers, subscriptions, camera, vibration, brightness and keep-awake requests of a state when the project leaves it. Several flows run independently. Operators can see and change the current states from the Host panel and Desktop Manager.

  Add `@remixapp/sdk/svelte` with `reactive()`, which makes the current state of a flow reactive in Svelte 5.

- 585c302: Run every project mount in its own iframe document on both the Android Host and the dev server. Resetting a project now discards its listeners, timers, module state and browser resources, and projects may use `document`, `window` and `document.body` directly.

  Block and report `context` calls made after a project has stopped, and release native listeners that previously kept every past mount in memory.

  Handle `screen.keyboard.adjust` natively and remove `screen.keyboard.nativeAdjust`.

- fb9b7e3: Rebuild `context.audio` on Web Audio. `play()` now returns a sound with an `ended` promise and its own pause, volume, fade and stop controls, and gain can exceed the original level. Only files passed to `preload()` are decoded and kept in memory; the `unload` option releases them after playback (the default), on reset or never, and `unload()` releases them directly. The path-based `pause`, `resume`, `fadeIn` and `fadeOut` methods are removed.

  Add `context.device.screen.keepAwake()`, which counts requests and turns the screen back on when the power button turns it off.

  Add `context.device.camera.attach()`, which reconnects the camera after the screen turns back on and turns it off with its video element or project.

- 8005178: Support standalone npm project creation on Windows and package Desktop Manager with a matching Android Host.

  Add runtime API 6 with managed device telemetry and commands, sessions, scoped storage, audio and browser simulation. Verify project startup after ADB installation, protect operator access and restore the previous project on failed replacement.

- 953d66c: Add `@remixapp/sdk/context`, which exports the context of the running project so any module can import it. `mount(container, context)` still receives the same object.

  Enter the initial state of a flow after the project is mounted, so flows can be defined at the top level of a module.

### Patch Changes

- Updated dependencies [0ee3fab]
- Updated dependencies [a63ccbe]
- Updated dependencies [75912c3]
- Updated dependencies [585c302]
- Updated dependencies [fb9b7e3]
- Updated dependencies [8005178]
- Updated dependencies [953d66c]
  - @remixapp/sdk@0.5.0

## 0.4.0

### Minor Changes

- 307f2ad: production Host를 지원하는 ADB stream project deploy 추가
- 9e6a60c: 프로젝트 lifecycle에 자동으로 정리되는 timer와 비동기 작업용 AbortSignal 추가

### Patch Changes

- Updated dependencies [9e6a60c]
  - @remixapp/sdk@0.4.0

## 0.3.1

### Patch Changes

- @remixapp/sdk@0.3.1

## 0.3.0

### Minor Changes

- 3b5e5da: Add per-rule native event `activityState` control with `always` as the default for newly built projects.
- 20c7c35: 안정적인 프로젝트 ID와 기기별 프로젝트 Constants를 추가하고, Host의 override 관리, 필수 값 검증, 런타임 설정 템플릿 및 `context.constants`를 지원합니다.
- 20c7c35: SDK, 개발 런타임 및 Android Host 전반에 단발, 패턴, 프리셋, 세기, 반복 재생 및 명시적 중지를 지원하는 진동 제어를 추가합니다.

### Patch Changes

- Updated dependencies [3b5e5da]
- Updated dependencies [20c7c35]
- Updated dependencies [20c7c35]
  - @remixapp/sdk@0.3.0

## 0.2.0

### Minor Changes

- Add native MQTT, namespaced events, the shared action contract, and paused-Activity native event rules.

  Projects built by this release require runtime API 2. Rebuild older project
  packages before installing them into Host 0.2.

### Patch Changes

- Updated dependencies
  - @remixapp/sdk@0.2.0
