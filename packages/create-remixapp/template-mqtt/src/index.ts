import type { RemixAppMount } from "@remixapp/sdk";

const CONNECTION = "primary";
const MAX_MESSAGES = 20;

export const mount: RemixAppMount = (container, context) => {
  const roomId = context.constants.roomId ?? "room-1";
  const outTopic = `rooms/${roomId}/out/solved`;
  const decoder = new TextDecoder();

  const root = document.createElement("main");
  root.className = "mqtt";

  const title = document.createElement("h1");
  title.textContent = `${context.project.name} · ${roomId}`;

  const status = document.createElement("p");
  status.className = "mqtt-status";
  status.textContent = "connecting";

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Send solved";

  const log = document.createElement("ul");
  log.className = "mqtt-log";

  const addLine = (text: string) => {
    const item = document.createElement("li");
    item.textContent = text;
    log.prepend(item);

    while (log.children.length > MAX_MESSAGES) {
      log.lastElementChild?.remove();
    }
  };

  const showStatus = (state: string, reason?: string) => {
    status.textContent = reason ? `${state} (${reason})` : state;
    root.dataset.state = state;
  };

  context.events.on("mqtt:status", ({ connection, state, reason }) => {
    if (connection === CONNECTION) {
      showStatus(state, reason);
    }
  });

  context.events.on("mqtt:message", ({ connection, topic, payload }) => {
    if (connection === CONNECTION) {
      addLine(`← ${topic} ${decoder.decode(payload)}`);
    }
  });

  button.addEventListener("click", async () => {
    try {
      await context.mqtt.publish(CONNECTION, outTopic, "1", { qos: 1 });
      addLine(`→ ${outTopic} 1`);
    } catch (error) {
      addLine(`publish failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

  void context.mqtt
    .getStatus(CONNECTION)
    .then(({ state, reason }) => showStatus(state, reason))
    .catch(() => showStatus("unavailable"));

  root.append(title, status, button, log);
  container.append(root);

  return () => {
    root.remove();
  };
};
