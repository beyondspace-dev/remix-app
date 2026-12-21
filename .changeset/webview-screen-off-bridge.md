---
"@remixapp/app": patch
---

Keep delivering Host events and native call results to the WebView while the screen is off. After about five minutes with the screen off, Android WebView stopped delivering them until the screen turned on again, so project code could not react to an MQTT message without waking the screen first. The Host now uses Capacitor's `useLegacyBridge` channel, which keeps working.
