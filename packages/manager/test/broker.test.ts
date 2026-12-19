import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import { commandTopic } from "../src/protocol.js";
import { BrokerService } from "../src/broker.js";
import {
  sanitizeCapabilities,
  validateArgs,
  channelOf,
  historyArgs,
  HOST_COMMANDS,
} from "../src/protocol.js";

test("advertised capabilities stay on project channel", () => {
  const [spec] = sanitizeCapabilities({
    commands: [
      {
        type: "project.reset",
        execution: "host",
        parameters: {
          n: { type: "integer", min: 1, max: 10, required: true },
        },
      },
      { type: "bad/+" },
    ],
  });
  assert.equal(channelOf(spec), "project");
  assert.ok(validateArgs(spec, {}));
  assert.ok(validateArgs(spec, { n: 0 }));
  assert.ok(validateArgs(spec, { n: 1.5 }));
  assert.equal(validateArgs(spec, { n: 1 }), null);
});

test("admin PIN accepts only 4 to 12 digits and stays out of the history", () => {
  const spec = HOST_COMMANDS.find((c) => c.type === "device.adminPin.set")!;
  for (const pin of ["", "123", "1234567890123", "12a4", 1234, undefined])
    assert.ok(validateArgs(spec, { pin }), String(pin));
  for (const pin of ["0000", "123456789012"])
    assert.equal(validateArgs(spec, { pin }), null);
  assert.deepEqual(historyArgs(spec.type, { pin: "0000" }), {});
});

test("unknown devices or groups never enqueue offline commands", () => {
  const service = new BrokerService();
  const command = { type: "project.reset", channel: "host" as const, args: {} };
  assert.equal(
    service.send({
      ...command,
      target: { kind: "devices", deviceIds: ["missing"] },
    }).results[0].ok,
    false,
  );
  assert.throws(() =>
    service.send({ ...command, target: { kind: "group", groupId: "missing" } }),
  );
  assert.throws(() =>
    service.send({
      ...command,
      args: { value: "x".repeat(65000) },
      target: { kind: "devices", deviceIds: ["x"] },
    }),
  );
  service.disconnect();
});

test("admin operations require a separate MQTT grant and project names cannot change channel", () => {
  for (const type of [
    "project.rollback",
    "project.constants.set",
    "project.reload",
    "device.adminPin.set",
    "device.adminPin.clear",
  ]) {
    assert.equal(commandTopic("host", type), "admin");
    assert.equal(commandTopic("project", type), "project");
  }
  assert.equal(commandTopic("host", "session.start"), "host");
});

test("commands are stamped with the clock of the device", async (t) => {
  const require = createRequire(import.meta.url);
  const packets = createRequire(require.resolve("mqtt"))("mqtt-packet");
  const commands: { issuedAt: number; expiresIn: number }[] = [];
  const server = net.createServer((socket) => {
    const send = (packet: object) => socket.write(packets.generate(packet));
    const state = (sub: string, data: object) =>
      send({
        cmd: "publish",
        topic: `remixapp/v1/site/devices/phone/${sub}`,
        payload: JSON.stringify(data),
        qos: 0,
        retain: false,
      });
    const parser = packets.parser();
    parser.on("packet", (packet: any) => {
      if (packet.cmd === "connect") send({ cmd: "connack", returnCode: 0 });
      if (packet.cmd === "subscribe") {
        const granted = packet.subscriptions.map(() => 1);
        send({ cmd: "suback", messageId: packet.messageId, granted });
        state("presence", { online: true, bootId: "boot" });
        state("heartbeat", { bootId: "boot", time: Date.now() + 60_000 });
      }
      if (packet.cmd === "publish") {
        commands.push(JSON.parse(packet.payload.toString()));
        send({ cmd: "puback", messageId: packet.messageId });
      }
    });
    socket.on("data", (data) => parser.parse(data));
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const service = new BrokerService();
  t.after(() => {
    service.disconnect();
    server.close();
  });
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(done());
  };

  service.connect({
    url: `mqtt://127.0.0.1:${(server.address() as net.AddressInfo).port}`,
    siteId: "site",
    username: "",
    clientId: "test",
    heartbeatStaleMs: 15_000,
  });
  await until(() => service.snapshot().devices[0]?.readiness === "ready");
  service.send({
    target: { kind: "devices", deviceIds: ["phone"] },
    channel: "host",
    type: "device.identify",
    args: {},
  });
  await until(() => commands.length === 1);

  const age = Date.now() + 60_000 - commands[0].issuedAt;
  assert.ok(Math.abs(age) < 1000, `age ${age}`);
  assert.ok(Math.abs(Date.now() - service.snapshot().history[0].issuedAt) < 1000);
});
