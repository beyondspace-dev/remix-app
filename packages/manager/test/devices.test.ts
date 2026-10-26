import assert from "node:assert/strict";
import test from "node:test";

import {
  getReadyDevices,
  ManagerError,
  selectAndroidDevice,
  type AndroidDevice,
} from "../src/index.js";

const devices: AndroidDevice[] = [
  { serial: "READY", state: "device", model: "Phone" },
  { serial: "OFFLINE", state: "offline" },
];

test("selects only ready Android devices", async () => {
  assert.deepEqual(getReadyDevices(devices), [devices[0]]);
  assert.equal(await selectAndroidDevice(devices), devices[0]);
  await assert.rejects(
    selectAndroidDevice(devices, "OFFLINE"),
    ManagerError,
  );
});
