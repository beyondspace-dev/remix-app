---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/sdk": minor
---

Add the `device:screen:on` and `device:screen:off` events, for project code and for `nativeEvents` rules. They are emitted only when the screen really turns on or off, unlike `device:status:screen`, which also reports setting changes. `held` is `true` when `keepAwake()` turns the screen back on right away.

This needs a Host of the same version.
