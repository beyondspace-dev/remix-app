# @remixapp/core

## 0.7.0

### Minor Changes

- 6adbbd2: Let a flow state take arguments. Annotate the second parameter of `enter` and pass them with `go(state, { args })`, which also enters the state again when the flow is already there. `preset` supplies the arguments for operators, `next()` and `initial`.

  Add `entry` and `expect(state)` to flows, so any module or component can read the arguments and share the scope of the current state.

  Add `is(order, state)` to flows, which compares the current state with another one in the order in which they are defined, such as `story.is(">=", "charging")`. Integer state names such as `"1"` now log a warning, because JavaScript does not keep their order.

  The type parameter of `context.flow` is now the map of arguments. Remove explicit type arguments such as `context.flow<"a" | "b">()`, which no longer compile.

  Raise the runtime API to 8. Projects built with this version need a Host of the same version or newer, so update the Host first.

- 6a625cd: `nativeEvents` rules now send WebView actions to the WebView right away, even while the screen is off, instead of holding them until the Activity resumes. Add `waitForResume: true` to a rule to keep the old behavior.

  Projects that were built before this change run with the new behavior on an updated Host, because their rules have no `waitForResume`. This needs a Host of the same version.

- 6a625cd: Add the `device:screen:on` and `device:screen:off` events, for project code and for `nativeEvents` rules. They are emitted only when the screen really turns on or off, unlike `device:status:screen`, which also reports setting changes. `held` is `true` when `keepAwake()` turns the screen back on right away.

  This needs a Host of the same version.

### Patch Changes

- 6a625cd: Play a repeating vibration again when `keepAwake()` turns the screen back on. Android stops app vibrations when the screen turns off, so a repeating pattern used to stay stopped after the power button was pressed.
- 6a625cd: Stop the short vibration that Android WebView makes on a long press. Project vibrations through `context.device.vibration` are not affected.

## 0.6.0

### Minor Changes

- d59e379: Replace the admin PIN prompt with a full screen keypad. A wrong PIN vibrates briefly and closes the screen, and changing the PIN no longer asks for the current one.

  Show whether a device has an admin PIN in Desktop Manager, and set, change or clear it from there.

- d59e379: Keep the system bars hidden when someone swipes from a screen edge while the kiosk is locked. The project still receives the whole touch. Set `screen.blockSystemBars` to `false` to turn this off.
- d59e379: Add `componentScope()` to `@remixapp/sdk/svelte`. It returns a context limited to the calling Svelte component and releases its sounds, timers, subscriptions, commands and brightness when the component is destroyed or fails to initialise.

  Raise the runtime API to 7. Projects built with this version need a Host of the same version or newer, so update the Host first.

- d59e379: Control devices connected over USB without a broker. Desktop Manager and the CLI offer the same commands as over a broker, also for devices that are not registered. USB is preferred while the same device is connected both ways. The Host must be updated to this version first.

### Patch Changes

- d59e379: Stop the previous project after a deploy. It used to keep running in a hidden WebView when the Host recreated its Activity.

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

- f8cb2f7: Report the device's WebView version to Desktop Manager, which now points out devices with an outdated WebView and how to update them.

## 0.4.0

### Minor Changes

- 307f2ad: production Host를 지원하는 ADB stream project deploy 추가
- 4191ce6: Device owner로 설치되지 않은 경우에도 가능한 정상 작동하도록 변경

## 0.3.1

## 0.3.0

### Minor Changes

- 3b5e5da: Add per-rule native event `activityState` control with `always` as the default for newly built projects.
- 20c7c35: 안정적인 프로젝트 ID와 기기별 프로젝트 Constants를 추가하고, Host의 override 관리, 필수 값 검증, 런타임 설정 템플릿 및 `context.constants`를 지원합니다.
- 20c7c35: SDK, 개발 런타임 및 Android Host 전반에 단발, 패턴, 프리셋, 세기, 반복 재생 및 명시적 중지를 지원하는 진동 제어를 추가합니다.

### Patch Changes

- 20c7c35: Android 화면 깨우기 동작을 수정하고, Host가 Device Owner로 프로비저닝된 경우 선언된 위험 권한을 자동으로 허용합니다.
- 20c7c35: Host 런타임, MQTT 및 native event 설정이 동일한 활성 프로젝트 manifest를 사용하도록 조회 경로를 native core 저장소로 통합합니다.

## 0.2.0

### Minor Changes

- Add native MQTT, namespaced events, the shared action contract, and paused-Activity native event rules.

  Host 0.2 implements runtime API 2 and rejects older project runtime contracts
  instead of loading them as compatible.
