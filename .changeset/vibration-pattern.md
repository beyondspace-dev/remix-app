---
"@remixapp/cli": minor
"@remixapp/sdk": minor
---

Add `vibrationPattern()`, which builds a vibration pattern from text such as `"fff_ fff__ 999"`. Every character is one frame, `1` to `f` set the intensity, and `0` or `_` pause. A frame lasts 50 ms by default. Pass a number to change that, `true` to repeat the pattern, or an object with `repeat` and either `frameMs` or the `duration` of the whole pattern.

Show the requested vibration intensity below the preview of the development server. Turn on the sound option there to hear the vibrations of the project, or open the editor to try a pattern by ear and copy its code.
