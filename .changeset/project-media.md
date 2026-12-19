---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Rebuild `context.audio` on Web Audio. `play()` now returns a sound with an `ended` promise and its own pause, volume, fade and stop controls, and gain can exceed the original level. Only files passed to `preload()` are decoded and kept in memory; the `unload` option releases them after playback (the default), on reset or never, and `unload()` releases them directly. The path-based `pause`, `resume`, `fadeIn` and `fadeOut` methods are removed.

Add `context.device.screen.keepAwake()`, which counts requests and turns the screen back on when the power button turns it off.

Add `context.device.camera.attach()`, which reconnects the camera after the screen turns back on and turns it off with its video element or project.
