import type { EventBus, SubscriptionScope } from "@remixapp/runtime";
import type {
  RemixProjectManifest,
  RemixActionType,
  RemixMqttMessage,
  RemixMqttStatus,
  RemixEventMap,
} from "@remixapp/sdk";
import type { DevLog } from "./log.js";
import type { DevScreen } from "./screen.js";
import type { DevStatusContext } from "./status.js";

export function resolveDevManifest(
  source: RemixProjectManifest,
  root: HTMLElement,
) {
  root.hidden = !Object.keys(source.constants ?? {}).length;
  const ids = Object.entries(source.constants ?? {});
  const key =
    "remix:dev:" + encodeURIComponent(source.projectId ?? source.name);
  const values: Record<string, string> = Object.create(null);
  let missing = false;
  if (ids.length) {
    const form = document.createElement("form");
    const inputs = new Map<string, HTMLInputElement>();
    for (const [id, spec] of ids) {
      const label = document.createElement("label");
      label.className = "field";
      label.textContent = spec.label ?? id;
      const input = document.createElement("input");
      input.type = spec.sensitive
        ? "password"
        : spec.type === "number"
          ? "number"
          : "text";
      input.step = "any";
      input.required = !!spec.required && spec.default === undefined;
      if (input.required) label.append(" (필수)");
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
    submit.textContent = "적용하고 새로고침";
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
    root.append(form);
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
  manifest: RemixProjectManifest,
  events: EventBus,
  scope: SubscriptionScope,
  status: DevStatusContext,
  screen: DevScreen,
  log: DevLog,
  invoke: (
    type: RemixActionType,
    args?: Record<string, unknown>,
  ) => Promise<void>,
) {
  const el = <T extends HTMLElement = HTMLInputElement>(attr: string) =>
    document.querySelector<T>(`[data-${attr}]`)!;
  const names = Object.keys(manifest.mqtt?.connections ?? {});
  if (!names.length) names.push("demo");
  const connection = el<HTMLSelectElement>("connection");
  if (!connection.options.length)
    connection.append(...names.map((name) => new Option(name, name)));
  const scenarioKey = "remix:scenario:" + (manifest.projectId ?? manifest.name);
  type Step = { at: number; type: keyof RemixEventMap; payload: any };
  let steps: Step[] = JSON.parse(localStorage.getItem(scenarioKey) ?? "[]");
  let recording = 0;
  let replaying = false;
  const showScenario = () => {
    el<HTMLButtonElement>("record").disabled = replaying;
    el("record").textContent = recording ? "기록 저장" : "기록 시작";
    el<HTMLButtonElement>("replay").disabled =
      !!recording || replaying || !steps.length;
    el("replay").textContent = replaying ? "재생 중" : "재생";
  };
  const readBattery = () => ({
    level: Number(el("battery").value) / 100,
    charging: el("charge").checked,
  });
  const readNetwork = (): RemixEventMap["device:status:network"] => ({
    connected: el("online").checked,
    type: el("online").checked ? "wifi" : "none",
  });
  Object.assign(status.simulated.battery, readBattery());
  Object.assign(status.simulated.network, readNetwork());
  el("battery-text").textContent = el("battery").value + "%";
  showScenario();
  function inject(type: keyof RemixEventMap, payload: any) {
    if (scope.lifecycle.signal.aborted) return;
    if (type === "device:status:battery") {
      Object.assign(status.simulated.battery, payload);
      el("battery").value = String(Math.round(payload.level * 100));
      el("battery-text").textContent = el("battery").value + "%";
      el("charge").checked = payload.charging;
      status.battery.emit();
    } else if (type === "device:status:network") {
      Object.assign(status.simulated.network, payload);
      el("online").checked = payload.connected;
      status.network.emit();
    } else if (type === "mqtt:message")
      events.emit(type, {
        ...payload,
        payload: new Uint8Array(payload.payload),
      });
    else if (type === "project:lifecycle" && payload.state === "paused")
      screen.setActive(false);
    else if (type === "project:lifecycle" && payload.state === "resumed")
      screen.setActive(true);
    else if (type === "device:status:screen") screen.setOn(payload.interactive);
    else if (type === "device:screen:on") screen.setOn(true);
    else if (type === "device:screen:off") screen.setOn(false);
    else events.emit(type, payload);
  }
  el("record").onclick = () => {
    if (replaying) return;
    if (recording) {
      localStorage.setItem(scenarioKey, JSON.stringify(steps));
      recording = 0;
    } else {
      steps = [];
      recording = performance.now();
    }
    showScenario();
  };
  el("replay").onclick = () => {
    if (recording || replaying || !steps.length) return;
    replaying = true;
    showScenario();
    for (const step of steps)
      scope.lifecycle.setTimeout(
        () => inject(step.type, step.payload),
        step.at,
      );
    scope.lifecycle.setTimeout(
      () => {
        replaying = false;
        showScenario();
      },
      steps[steps.length - 1].at + 1,
    );
  };
  el("battery").oninput = () => {
    el("battery-text").textContent = el("battery").value + "%";
  };
  el("battery").onchange = el("charge").onchange = () =>
    inject("device:status:battery", readBattery());
  el("online").onchange = () => inject("device:status:network", readNetwork());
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
        const name = live;
        live = "";
        events.emit("mqtt:status", connected(name));
        el("connect").textContent = "연결";
        return;
      }
      const url = el("url").value;
      if (!/^wss?:\/\//.test(url))
        throw Error("ws:// 또는 wss://로 시작하는 주소를 입력하세요");
      const mqtt = await import("mqtt");
      if (scope.lifecycle.signal.aborted) return;
      const name = el("connection").value;
      live = name;
      const socket = (client = mqtt.connect(url, {
        clean: true,
        reconnectPeriod: 0,
      }));
      el("connect").textContent = "연결 해제";
      socket.on("error", (e) => log("mqtt", e.message, true));
      socket.on("message", (topic, bytes) => receive(name, topic, bytes));
      socket.on("connect", () => {
        events.emit("mqtt:status", connected(name));
        const filters =
          manifest.mqtt?.connections[name]?.subscriptions.map(
            (x) => x.filter,
          ) ?? [];
        if (filters.length) socket.subscribe(filters);
      });
      socket.on("close", () => {
        if (client !== socket || scope.lifecycle.signal.aborted) return;
        el("connect").textContent = "시뮬레이터로 전환";
        log("mqtt", "외부 브로커 연결이 끊겼습니다.", true);
        events.emit("mqtt:status", connected(name));
      });
    } catch (error) {
      log("mqtt", error instanceof Error ? error.message : error, true);
    }
  };
  scope.add(() => {
    client?.end(true);
    el("connect").textContent = "연결";
  });
  let depth = 0;
  for (const type of [
    "device:status:battery",
    "device:status:network",
    "device:status:screen",
    "device:status:keyboard",
    "device:screen:on",
    "device:screen:off",
    "device:key",
    "project:lifecycle",
    "mqtt:message",
    "mqtt:status",
  ] as const) {
    events.on(type, (payload: any) => {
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
          (rule.activityState === "inactive" && screen.isActive()) ||
          (rule.activityState === "resumed" && !screen.isActive()) ||
          !match(payload, rule.when)
        )
          continue;
        const until = Date.now() + rule.expiresIn;
        const run = async () => {
          for (const action of rule.actions) {
            while (
              rule.waitForResume &&
              action.executor === "webview" &&
              !screen.isActive() &&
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
        void run().catch((e) => log("rule", String(e), true));
      }
    });
  }
  return {
    connected,
    async publish(
      connection: string,
      topic: string,
      payload: string | Uint8Array,
    ) {
      log(
        "mqtt.publish",
        `${connection} ${topic} ${typeof payload === "string" ? payload : payload.byteLength + " bytes"}`,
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
