import type { EventBus, SubscriptionScope } from "@remixapp/runtime";
import type {
  RemixProjectManifest,
  RemixActionType,
  RemixMqttMessage,
  RemixMqttStatus,
  RemixEventMap,
} from "@remixapp/sdk";
import type { DevStatusContext } from "./status.js";

export function resolveDevManifest(
  source: RemixProjectManifest,
  root: HTMLElement,
) {
  const ids = Object.entries(source.constants ?? {});
  const key =
    "remix:dev:" + encodeURIComponent(source.projectId ?? source.name);
  const values: Record<string, string> = Object.create(null);
  let missing = false;
  if (ids.length) {
    const form = document.createElement("form");
    form.innerHTML = "<strong>Constants</strong>";
    const inputs = new Map<string, HTMLInputElement>();
    for (const [id, spec] of ids) {
      const label = document.createElement("label");
      label.textContent = spec.label ?? id;
      const input = document.createElement("input");
      input.type = spec.sensitive
        ? "password"
        : spec.type === "number"
          ? "number"
          : "text";
      input.step = "any";
      input.required = !!spec.required && spec.default === undefined;
      input.placeholder = spec.placeholder ?? id;
      const value =
        (spec.sensitive ? sessionStorage : localStorage).getItem(
          key + ":" + id,
        ) ?? spec.default;
      if (value !== undefined) {
        input.value = value;
        values[id] = value;
      }
      if (input.required && value === undefined) missing = true;
      label.append(input);
      form.append(label);
      inputs.set(id, input);
    }
    const submit = document.createElement("button");
    submit.textContent = "Apply & reload";
    form.append(submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      for (const [id, spec] of ids) {
        const v = inputs.get(id)!.value;
        const storage = spec.sensitive ? sessionStorage : localStorage;
        if (v === "") storage.removeItem(key + ":" + id);
        else storage.setItem(key + ":" + id, v);
      }
      location.reload();
    };
    root.prepend(form);
  }
  const manifest = structuredClone(source);
  for (const field of ["mqtt", "input", "screen", "nativeEvents"] as const) {
    if (!manifest[field]) continue;
    manifest[field] = JSON.parse(
      JSON.stringify(manifest[field]),
      (_key, value) =>
        typeof value === "string"
          ? value.replace(
              /\{\{Constants\.([a-zA-Z]\w*)\}\}/g,
              (_: string, id: string) => values[id] ?? "",
            )
          : value,
    );
  }
  return { manifest, values, missing };
}

function match(payload: unknown, when: Record<string, unknown>) {
  return Object.entries(when).every(([path, condition]) => {
    const v = path
      .split(".")
      .reduce<unknown>(
        (o, key) =>
          o && typeof o === "object"
            ? (o as Record<string, unknown>)[key]
            : undefined,
        payload,
      );
    if (!condition || typeof condition !== "object") return v === condition;
    return Object.entries(condition).every(([op, x]) => {
      switch (op) {
        case "eq":
          return v === x;
        case "ne":
          return v !== x;
        case "exists":
          return (v !== undefined) === x;
        case "in":
          return Array.isArray(x) && x.includes(v);
        case "contains":
          return typeof v === "string" && v.includes(x);
        case "gt":
          return typeof v === "number" && v > x;
        case "gte":
          return typeof v === "number" && v >= x;
        case "lt":
          return typeof v === "number" && v < x;
        case "lte":
          return typeof v === "number" && v <= x;
        default:
          return false;
      }
    });
  });
}

export function installSimulator(
  root: HTMLElement,
  manifest: RemixProjectManifest,
  events: EventBus,
  scope: SubscriptionScope,
  status: DevStatusContext,
  invoke: (
    type: RemixActionType,
    args?: Record<string, unknown>,
  ) => Promise<void>,
) {
  root.innerHTML = `
  <strong>Device simulator</strong>
  <label>Battery <input data-battery type="range" min="0" max="100" value="100"></label>
  <label><input data-charge type="checkbox" checked> Charging</label>
  <label><input data-online type="checkbox" checked> Network</label>
  <strong>MQTT</strong>
  <select data-connection></select>
  <input data-topic placeholder="Topic" value="demo/test">
  <input data-payload placeholder="Payload" value="hello">
  <button data-inject>Receive</button>
  <details><summary>External broker</summary>
  <input data-url placeholder="wss://broker/mqtt"><button data-connect>Connect</button></details>
  <strong>Scenario</strong>
  <button data-record>Record</button><button data-replay>Replay</button>
  <pre data-log></pre>`;
  const el = <T extends HTMLElement = HTMLInputElement>(attr: string) =>
    root.querySelector<T>("[data-" + attr + "]")!;
  const log = (...parts: unknown[]) => {
    const field = el("log");
    field.textContent = (
      new Date().toLocaleTimeString() +
      " " +
      parts
        .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
        .join(" ") +
      "\n" +
      field.textContent
    ).slice(0, 5000);
  };
  const names = Object.keys(manifest.mqtt?.connections ?? {});
  if (!names.length) names.push("demo");
  for (const name of names)
    el<HTMLSelectElement>("connection").add(new Option(name, name));
  let active = true;
  const scenarioKey = "remix:scenario:" + (manifest.projectId ?? manifest.name);
  type Step = { at: number; type: keyof RemixEventMap; payload: any };
  let steps: Step[] = JSON.parse(localStorage.getItem(scenarioKey) ?? "[]");
  let recording = 0;
  let replaying = false;
  function inject(type: keyof RemixEventMap, payload: any) {
    if (scope.lifecycle.signal.aborted) return;
    if (type === "device:status:battery") {
      Object.assign(status.simulated.battery, payload);
      status.battery.emit();
    } else if (type === "device:status:network") {
      Object.assign(status.simulated.network, payload);
      status.network.emit();
    } else if (type === "mqtt:message")
      events.emit(type, {
        ...payload,
        payload: new Uint8Array(payload.payload),
      });
    else events.emit(type, payload);
  }
  el("record").onclick = () => {
    if (replaying) return;
    if (recording) {
      localStorage.setItem(scenarioKey, JSON.stringify(steps));
      recording = 0;
      el("record").textContent = "Record";
    } else {
      steps = [];
      recording = performance.now();
      el("record").textContent = "Save";
    }
  };
  el("replay").onclick = () => {
    if (recording || replaying || !steps.length) return;
    replaying = true;
    for (const step of steps)
      scope.lifecycle.setTimeout(
        () => inject(step.type, step.payload),
        step.at,
      );
    scope.lifecycle.setTimeout(
      () => {
        replaying = false;
      },
      steps[steps.length - 1].at + 1,
    );
  };
  el("battery").oninput = el("charge").onchange = () =>
    inject("device:status:battery", {
      level: Number(el("battery").value) / 100,
      charging: el("charge").checked,
    });
  el("online").onchange = () =>
    inject("device:status:network", {
      connected: el("online").checked,
      type: el("online").checked ? "wifi" : "none",
    });
  let client: import("mqtt").MqttClient | undefined;
  let live = "";
  const connected = (connection: string): RemixMqttStatus => ({
    connection,
    state:
      live === connection && !client?.connected ? "disconnected" : "connected",
    reason: connection !== live ? "Dev simulator" : undefined,
  });
  const receive = (connection: string, topic: string, bytes: Uint8Array) => {
    const msg: RemixMqttMessage = {
      connection,
      topic,
      payload: bytes,
      qos: 0,
      retained: false,
      duplicate: false,
      receivedAt: Date.now(),
    };
    events.emit("mqtt:message", msg);
  };
  el("inject").onclick = () =>
    receive(
      el("connection").value,
      el("topic").value,
      new TextEncoder().encode(el("payload").value),
    );
  el("connect").onclick = async () => {
    try {
      if (client) {
        client.end(true);
        client = undefined;
        live = "";
        el("connect").textContent = "Connect";
        return;
      }
      const url = el("url").value;
      if (!/^wss?:\/\//.test(url)) throw Error("Enter a WebSocket URL");
      const mqtt = await import("mqtt");
      if (scope.lifecycle.signal.aborted) return;
      const name = el("connection").value;
      live = name;
      const socket = (client = mqtt.connect(url, {
        clean: true,
        reconnectPeriod: 0,
      }));
      el("connect").textContent = "Disconnect";
      socket.on("error", (e) => log(e.message));
      socket.on("message", (topic, bytes) => receive(name, topic, bytes));
      socket.on("connect", () => {
        events.emit("mqtt:status", connected(name));
        const filters =
          manifest.mqtt?.connections[name]?.subscriptions.map(
            (x) => x.filter,
          ) ?? [];
        if (filters.length) socket.subscribe(filters);
      });
      socket.on("close", () => events.emit("mqtt:status", connected(name)));
    } catch (error) {
      log(String(error));
    }
  };
  scope.add(() => {
    client?.end(true);
    root.replaceChildren();
  });
  let depth = 0;
  for (const type of [
    "device:status:battery",
    "device:status:network",
    "device:status:screen",
    "device:status:keyboard",
    "device:key",
    "project:lifecycle",
    "mqtt:message",
    "mqtt:status",
  ] as const) {
    events.on(type, (payload: any) => {
      if (type === "project:lifecycle")
        active = payload.state === "mounted" || payload.state === "resumed";
      log(type, type === "mqtt:message" ? payload.topic : payload);
      if (recording && steps.length < 500)
        steps.push({
          at: Math.round(performance.now() - recording),
          type,
          payload:
            type === "mqtt:message"
              ? { ...payload, payload: Array.from(payload.payload) }
              : payload,
        });
      if (depth > 5) return;
      for (const rule of manifest.nativeEvents?.rules ?? []) {
        if (
          rule.on !== type ||
          (rule.activityState === "inactive" && active) ||
          (rule.activityState === "resumed" && !active) ||
          !match(payload, rule.when)
        )
          continue;
        const until = Date.now() + rule.expiresIn;
        const run = async () => {
          for (const action of rule.actions) {
            while (
              action.executor === "webview" &&
              !active &&
              Date.now() < until &&
              !scope.lifecycle.signal.aborted
            )
              await new Promise((r) => setTimeout(r, 100));
            if (Date.now() >= until || scope.lifecycle.signal.aborted) return;
            log("rule", action.type);
            depth++;
            try {
              await invoke(action.type, action.args);
            } finally {
              depth--;
            }
          }
        };
        void run().catch((e) => log(String(e)));
      }
    });
  }
  return {
    log,
    connected,
    async publish(
      connection: string,
      topic: string,
      payload: string | Uint8Array,
    ) {
      log(
        "publish",
        connection,
        topic,
        typeof payload === "string" ? payload : payload.byteLength + " bytes",
      );
      if (connection === live && client) {
        if (!client.connected) throw Error("External broker unavailable");
        await client.publishAsync(
          topic,
          typeof payload === "string"
            ? payload
            : (new Uint8Array(payload) as Buffer),
        );
      }
    },
  };
}
