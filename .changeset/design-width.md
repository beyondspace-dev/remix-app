---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Add `screen.designWidth`, which lays out the project at a fixed width and scales it to fill the screen, so sizes from a design file can be used as they are. Add `context.device.screen.getPixelRatio()` for sizing a canvas under that scale.

Ignore the Android font size setting, so text keeps the size written in CSS.
