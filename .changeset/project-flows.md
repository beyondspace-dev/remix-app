---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Add the optional `context.flow()`, which defines a named set of states and releases the sounds, timers, subscriptions, camera, vibration, brightness and keep-awake requests of a state when the project leaves it. Several flows run independently. Operators can see and change the current states from the Host panel and Desktop Manager.

Add `@remixapp/sdk/svelte` with `reactive()`, which makes the current state of a flow reactive in Svelte 5.
