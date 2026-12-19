---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Add `componentScope()` to `@remixapp/sdk/svelte`. It returns a context limited to the calling Svelte component and releases its sounds, timers, subscriptions, commands and brightness when the component is destroyed or fails to initialise.

Raise the runtime API to 7. Projects built with this version need a Host of the same version or newer, so update the Host first.
