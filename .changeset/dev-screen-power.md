---
"@remixapp/cli": minor
---

Replace the pause button of the dev page with a screen on and off button. It changes the lifecycle, `visibilitychange` and `device:status:screen` in the same order as a device, and follows `wake()` and `keepAwake()`.
