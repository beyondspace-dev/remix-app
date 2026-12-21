---
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/sdk": minor
---

`nativeEvents` rules now send WebView actions to the WebView right away, even while the screen is off, instead of holding them until the Activity resumes. Add `waitForResume: true` to a rule to keep the old behavior.

Projects that were built before this change run with the new behavior on an updated Host, because their rules have no `waitForResume`. This needs a Host of the same version.
