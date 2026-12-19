---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/create": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Add `@remixapp/sdk/context`, which exports the context of the running project so any module can import it. `mount(container, context)` still receives the same object.

Enter the initial state of a flow after the project is mounted, so flows can be defined at the top level of a module.
