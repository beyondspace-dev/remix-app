---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Let a flow state take arguments. Annotate the second parameter of `enter` and pass them with `go(state, { args })`, which also enters the state again when the flow is already there. `preset` supplies the arguments for operators, `next()` and `initial`.

Add `entry` and `expect(state)` to flows, so any module or component can read the arguments and share the scope of the current state.

Add `is(order, state)` to flows, which compares the current state with another one in the order in which they are defined, such as `story.is(">=", "charging")`. Integer state names such as `"1"` now log a warning, because JavaScript does not keep their order.

The type parameter of `context.flow` is now the map of arguments. Remove explicit type arguments such as `context.flow<"a" | "b">()`, which no longer compile.

Raise the runtime API to 8. Projects built with this version need a Host of the same version or newer, so update the Host first.
