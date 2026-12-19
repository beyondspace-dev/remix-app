import { parseArgs } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { resolveAdb, UsbLinks, watchDevices } from "@remixapp/manager";
import { BrokerService } from "@remixapp/manager/broker";
import { ID_PATTERN, isRecord } from "@remixapp/manager/protocol";
import { RemixCliError } from "./errors.js";

export async function monitor(command: string, args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      device: { type: "string" },
      group: { type: "string" },
      project: { type: "boolean" },
      args: { type: "string" },
    },
  });
  const { device, group } = values;
  const write = command === "reset" || command === "command";
  if ((device && group) || (write && !(device || group)))
    throw new RemixCliError("Choose one --device or --group");
  if (positionals.length !== (command === "command" ? 1 : 0))
    throw new RemixCliError("Expected command type only for command");
  const url = process.env.REMIX_BROKER;
  const siteId = process.env.REMIX_SITE ?? "default";
  const username = process.env.REMIX_USERNAME ?? "";
  const password = process.env.REMIX_PASSWORD;
  if (!ID_PATTERN.test(siteId)) throw new RemixCliError("Invalid REMIX_SITE");
  const brokerUrl = url ? new URL(url) : undefined;
  if (
    brokerUrl &&
    (!["mqtts:", "mqtt:"].includes(brokerUrl.protocol) ||
    brokerUrl.username ||
    brokerUrl.password ||
    brokerUrl.search ||
    brokerUrl.hash ||
    ((username || password) && brokerUrl.protocol !== "mqtts:"))
  )
    throw new RemixCliError(
      "Invalid broker. Use MQTT with TLS for authentication.",
    );
  const params: unknown = JSON.parse(values.args ?? "{}");
  if (!isRecord(params))
    throw new RemixCliError("--args must be a JSON object");
  const service = new BrokerService();
  const usb = new AbortController();
  const selected = () =>
    service
      .snapshot()
      .devices.filter(
        (d) =>
          (!device || d.deviceId === device) &&
          (!group || d.device.groupId === group),
      );
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.once("SIGINT", stop);
  try {
    if (url) {
      service.connect({
        url,
        siteId,
        username,
        password,
        clientId: "",
        heartbeatStaleMs: 15000,
      });
      const deadline = Date.now() + 15000;
      while (
        !stopped &&
        service.snapshot().broker.state !== "connected" &&
        Date.now() < deadline
      )
        await delay(100);
      if (stopped) return;
      if (service.snapshot().broker.state !== "connected")
        throw new RemixCliError(
          service.snapshot().broker.error ?? "Broker unavailable",
        );
    } else {
      service.siteId = siteId;
      await watchUsb(service, usb.signal);
      if (stopped) return;
    }
    // Observe a full heartbeat interval to discover all members before fan-out.
    const discovery = Date.now() + 6000;
    // Allow one more pulse for online devices if the first heartbeat was missed.
    while (!stopped && Date.now() < discovery + 6000) {
      const targets = selected();
      const waiting = targets.some(
        (d) => d.online && (!d.lastHeartbeatAt || !d.runtime.runtimeId),
      );
      if (
        device &&
        targets[0]?.readiness === "ready" &&
        targets[0].runtime.runtimeId
      )
        break;
      if (Date.now() >= discovery && !waiting) break;
      await delay(100);
    }
    if (stopped) return;
    if (!write) {
      do {
        const list = selected();
        console.log(
          JSON.stringify(
            command === "devices"
              ? list.map((d) => ({
                  id: d.deviceId,
                  group: d.device.groupId,
                  name: d.device.deviceName,
                  readiness: d.readiness,
                }))
              : list,
          ),
        );
        if (command !== "monitor") break;
        await delay(2000);
      } while (!stopped);
      return;
    }
    const batch = service.send({
      type: command === "reset" ? "project.reset" : positionals[0],
      channel: command === "command" && values.project ? "project" : "host",
      args: params,
      target: group
        ? { kind: "group", groupId: group }
        : { kind: "devices", deviceIds: [device!] },
    });
    const history = () =>
      service.snapshot().history.filter((r) => r.batchId === batch.batchId);
    while (
      !stopped &&
      history().some((r) => r.status === "pending" || r.status === "accepted")
    )
      await delay(100);
    console.log(
      JSON.stringify({
        results: batch.results,
        responses: history().map(({ args, ...record }) => record),
      }),
    );
    if (
      batch.results.some((r) => !r.ok) ||
      history().length !== batch.results.length ||
      history().some((r) => r.status !== "completed")
    )
      process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", stop);
    usb.abort();
    service.disconnect();
  }
}

/** Resolves once the first device list is known, then keeps the links current. */
async function watchUsb(
  service: BrokerService,
  signal: AbortSignal,
): Promise<void> {
  const links = new UsbLinks(service);
  signal.addEventListener("abort", () => links.stop(), { once: true });
  const lists = watchDevices(resolveAdb(), { signal });
  const first = await lists.next();
  if (first.done) throw new RemixCliError("ADB device tracker stopped");
  links.update(first.value);
  void (async () => {
    for await (const devices of lists) links.update(devices);
  })().catch(() => links.stop());
}
