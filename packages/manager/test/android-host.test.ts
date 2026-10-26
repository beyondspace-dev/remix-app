import assert from "node:assert/strict";
import test from "node:test";

import { isAndroidHostDeviceOwner } from "../src/android-host.js";

test("matches only the Remix Host Device Owner", () => {
  assert.equal(
    isAndroidHostDeviceOwner(
      "User 0: admin=com.fainthit.remix/.RemixDeviceAdminReceiver,DeviceOwner",
    ),
    true,
  );
  assert.equal(
    isAndroidHostDeviceOwner(
      "User 0: admin=com.example/.DeviceAdminReceiver,DeviceOwner",
    ),
    false,
  );
  assert.equal(
    isAndroidHostDeviceOwner(
      "User 150: admin=com.fainthit.remix/.RemixDeviceAdminReceiver,ManagedProfileOwner",
    ),
    false,
  );
});
