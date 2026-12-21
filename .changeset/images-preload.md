---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/sdk": minor
---

Add `context.images.preload()` and `unload()`. Preloaded images appear in the first frame that shows them, in `<img>` and in CSS backgrounds that use the same URL. They are kept until `unload()` or until the project stops.

`context.images` and `context.audio` both take a path under `resources/` or the URL of an imported file.

This needs a Host of the same version.
