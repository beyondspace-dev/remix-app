import test from "node:test";
import assert from "node:assert/strict";
import { commandTopic } from "../src/protocol.js";
import { BrokerService } from "../src/broker.js";
import {
  sanitizeCapabilities,
  validateArgs,
  channelOf,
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
  ]) {
    assert.equal(commandTopic("host", type), "admin");
    assert.equal(commandTopic("project", type), "project");
  }
  assert.equal(commandTopic("host", "session.start"), "host");
});
