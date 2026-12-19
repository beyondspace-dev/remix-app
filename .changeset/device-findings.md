---
"@remixapp/app": minor
"@remixapp/cli": minor
"@remixapp/core": minor
"@remixapp/runtime": minor
"@remixapp/sdk": minor
---

Open the main camera that can focus when a device has several cameras on the same side, instead of the ultra wide lens the WebView may prefer. Add `context.device.camera.list()` and the `id` option of `attach()` to open a specific camera.

Kill the WebView process when a project stops responding, so the automatic restart also recovers from an endless loop. A crashed WebView process now restarts the project instead of closing the Host.

Send the device clock with every heartbeat and stamp Desktop Manager commands with it, so devices whose clock has drifted accept commands.
