---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
"@remixapp/create": minor
---

Run every project mount in its own iframe document on both the Android Host and the dev server. Resetting a project now discards its listeners, timers, module state and browser resources, and projects may use `document`, `window` and `document.body` directly.

Block and report `context` calls made after a project has stopped, and release native listeners that previously kept every past mount in memory.

Handle `screen.keyboard.adjust` natively and remove `screen.keyboard.nativeAdjust`.
