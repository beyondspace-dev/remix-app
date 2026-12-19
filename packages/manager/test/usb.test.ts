import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { BrokerService } from "../src/broker.js";
import type { LogEntry } from "../src/protocol.js";
import { UsbLinks } from "../src/usb.js";

type Frame = { topic: string; data: any };

class FakeHost {
  socket?: net.Socket;
  requests: string[] = [];
  commands: Frame[] = [];
  connections = 0;

  constructor(
    readonly hello: object,
    readonly reply: "host" | "old" | "stopped" = "host",
  ) {}

  send(topic: string, data: unknown) {
    this.raw({ topic, data });
  }

  raw(value: unknown) {
    const body = Buffer.from(JSON.stringify(value));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(body.length);
    this.socket!.write(Buffer.concat([length, body]));
  }

  accept(socket: net.Socket) {
    this.connections += 1;
    this.socket = socket;
    let buffer = Buffer.alloc(0);
    let step = 0;
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const size =
          step < 2
            ? parseInt(buffer.subarray(0, 4).toString(), 16)
            : step === 2
              ? 0
              : buffer.readUInt32BE(0);
        if (buffer.length < 4 + size) return;
        const head = buffer.subarray(0, 4);
        const body = buffer.subarray(4, 4 + size).toString();
        buffer = buffer.subarray(4 + size);
        if (step < 2) {
          this.requests.push(body);
          if (step === 1 && this.reply === "stopped")
            return void socket.end("FAIL0006closed");
          socket.write("OKAY");
        } else if (step === 2) {
          assert.equal(head.toString(), "RMXM");
          if (this.reply === "old") {
            this.raw({ ok: false, error: "Unsupported deploy protocol" });
            return void socket.end();
          }
          this.send("hello", this.hello);
          this.send("presence", { online: true, bootId: "boot" });
          this.send("heartbeat", { bootId: "boot", time: Date.now() + 60_000 });
        } else {
          const frame: Frame = JSON.parse(body);
          if (frame.topic !== "ping") this.commands.push(frame);
        }
        step += 1;
      }
    });
  }
}

async function setup(t: TestContext, host: FakeHost, siteId = "site") {
  const server = net.createServer((socket) => host.accept(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const service = new BrokerService();
  service.siteId = siteId;
  const links = new UsbLinks(
    service,
    (server.address() as net.AddressInfo).port,
  );
  t.after(() => {
    links.stop();
    service.disconnect();
    server.close();
  });
  links.update([{ serial: "R3:5555", state: "device" }]);
  return { service, links };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 500 && !done(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(done());
}

test("an unregistered device is managed over USB without a broker", async (t) => {
  const host = new FakeHost({});
  const { service, links } = await setup(t, host);
  const logs: LogEntry[] = [];
  service.on("logs", (entries) => logs.push(...entries));
  const device = () => service.snapshot().devices[0];
  await until(() => device()?.readiness === "ready");
  assert.deepEqual(host.requests, [
    "host:transport:R3:5555",
    "localabstract:remixapp-manager-v1",
  ]);
  assert.equal(device().deviceId, "r3-5555");
  assert.equal(device().serial, "R3:5555");
  assert.equal(service.snapshot().broker.state, "disconnected");
  assert.equal(service.snapshot().usb["R3:5555"], "connected");

  host.send("state/device", { deviceName: "phone", groupId: "room1" });
  host.send("state/runtime", {
    status: "mounted",
    projectId: "locker",
    runtimeId: "run",
    sessionId: "s1",
    sessionRevision: 3,
  });
  host.send("state/project", { hintVisible: false });
  host.send("capabilities", { commands: [{ type: "hint" }] });
  host.send("logs", { message: "mounted" });
  host.send("events", { type: "opened" });
  await until(() => logs.length === 2);
  assert.deepEqual(device().project, { hintVisible: false });

  const target = { kind: "group" as const, groupId: "room1" };
  const send = (channel: "host" | "project", type: string, args = {}) =>
    assert.ok(service.send({ target, channel, type, args }).results[0].ok);
  send("project", "hint");
  send("host", "device.identify");
  send("host", "device.adminPin.set", { pin: "0000" });
  await until(() => host.commands.length === 3);
  assert.deepEqual(
    host.commands.map((frame) => [frame.topic, frame.data.type]),
    [
      ["project", "hint"],
      ["host", "device.identify"],
      ["admin", "device.adminPin.set"],
    ],
  );
  const [hint] = host.commands;
  assert.equal(hint.data.runtimeId, "run");
  assert.equal(hint.data.sessionRevision, 3);
  assert.ok(Math.abs(Date.now() + 60_000 - hint.data.issuedAt) < 1000);

  host.send("responses", { id: hint.data.id, status: "accepted" });
  host.send("responses", { id: hint.data.id, status: "completed", result: 1 });
  const record = () =>
    service.snapshot().history.find((item) => item.id === hint.data.id)!;
  await until(() => record().status === "completed");
  assert.equal(record().result, 1);

  service.disconnect();
  assert.equal(device().readiness, "ready");
  assert.equal(service.snapshot().history.length, 3);

  links.update([]);
  assert.equal(service.snapshot().devices.length, 0);
  assert.deepEqual(service.snapshot().usb, {});
});

test("a registration is used only for its own site", async (t) => {
  const host = new FakeHost({ deviceId: "phone", siteId: "site" });
  const { service } = await setup(t, host);
  const id = () => service.snapshot().devices[0]?.deviceId;
  await until(() => id() === "phone");
  service.siteId = "other";
  assert.equal(id(), "r3-5555");
  host.send("hello", { deviceId: "tablet", siteId: "other" });
  await until(() => id() === "tablet");
});

test("a dropped link goes offline and reconnects", async (t) => {
  const host = new FakeHost({});
  const { service } = await setup(t, host);
  const device = () => service.snapshot().devices[0];
  await until(() => device()?.readiness === "ready");
  host.socket!.destroy();
  await until(() => device().readiness === "offline");
  assert.equal(
    service.send({
      target: { kind: "devices", deviceIds: ["r3-5555"] },
      channel: "host",
      type: "device.identify",
      args: {},
    }).results[0].reason,
    "장치가 오프라인입니다.",
  );
  await until(() => device().readiness === "ready");
  assert.equal(host.connections, 2);
});

test("stopped and outdated Hosts are reported", async (t) => {
  for (const [reply, state] of [
    ["stopped", "closed"],
    ["old", "outdated"],
  ] as const) {
    const { service } = await setup(t, new FakeHost({}, reply));
    await until(() => service.snapshot().usb["R3:5555"] === state);
    assert.equal(service.snapshot().devices.length, 0);
  }
});
