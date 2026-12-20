import type {
  RemixHostPanelButton,
  RemixHostPanelContext,
  RemixHostPanelStatus,
} from "@remixapp/sdk";
import type { FlowOperator } from "./flow.js";

export interface HostPanelActionOptions {
  setStatus?(message: string, failed?: boolean): void;
  setError?(message: string): void;
}

export interface HostPanelContextOptions extends HostPanelActionOptions {
  statusRoot: HTMLElement | null;
  buttonRoot: HTMLElement | null;
}

export function createHostPanelContext(
  options: HostPanelContextOptions,
): RemixHostPanelContext {
  const statusItems = new Map<string, RemixHostPanelStatus>();

  return {
    buttons: {
      set: (buttons) => {
        if (!options.buttonRoot) return;

        if (buttons.length === 0) {
          options.buttonRoot.hidden = true;
          return;
        }

        options.buttonRoot.hidden = false;
        options.buttonRoot?.replaceChildren(
          ...buttons.map((item) => createHostPanelButton(item, options)),
        );
      },
      clear: () => {
        options.buttonRoot?.replaceChildren();
      },
    },
    status: {
      set: (items) => {
        statusItems.clear();

        for (const item of items) {
          statusItems.set(item.id, item);
        }

        renderHostPanelStatus(options.statusRoot, statusItems);
      },
      setText: (id, text) => {
        const item = statusItems.get(id);

        if (!item) {
          return;
        }

        statusItems.set(id, { ...item, text });
        renderHostPanelStatus(options.statusRoot, statusItems);
      },
      remove: (id) => {
        statusItems.delete(id);
        renderHostPanelStatus(options.statusRoot, statusItems);
      },
      clear: () => {
        statusItems.clear();
        renderHostPanelStatus(options.statusRoot, statusItems);
      },
    },
  };
}

/** Renders one group of buttons per flow and marks the current state. */
export function createFlowPanel(
  root: HTMLElement | null,
  options: HostPanelActionOptions,
): (operator: FlowOperator) => void {
  return ({ flows, move }) => {
    if (!root) return;
    root.hidden = flows.length === 0;
    root.replaceChildren(
      ...flows.map((flow) => {
        const group = document.createElement("div");
        const title = document.createElement("strong");
        const buttons = document.createElement("div");
        title.textContent = flow.label;
        buttons.className = "buttons";
        buttons.append(
          ...flow.states.map(({ id, label, disabled = false }) => {
            const button = createHostPanelButton(
              { label, action: () => move(flow.name, id) },
              options,
            );
            button.setAttribute("aria-pressed", String(id === flow.current));
            button.disabled = disabled;
            return button;
          }),
        );
        group.role = "group";
        group.ariaLabel = flow.label;
        group.append(title, buttons);
        return group;
      }),
    );
  };
}

export function createNoopHostPanelContext(): RemixHostPanelContext {
  return {
    buttons: {
      set: () => {},
      clear: () => {},
    },
    status: {
      set: () => {},
      setText: () => {},
      remove: () => {},
      clear: () => {},
    },
  };
}

function createHostPanelButton(
  item: RemixHostPanelButton,
  options: HostPanelActionOptions,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = item.label;
  button.addEventListener("click", () => {
    void runHostPanelButtonAction(button, item, options);
  });
  return button;
}

async function runHostPanelButtonAction(
  button: HTMLButtonElement,
  item: RemixHostPanelButton,
  options: HostPanelActionOptions,
): Promise<void> {
  button.disabled = true;

  try {
    await item.action();
    options.setStatus?.(`${item.label} 실행 완료`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    options.setStatus?.(`${item.label} 실행 실패: ${message}`, true);
    options.setError?.(message);
    console.error(error);
  } finally {
    button.disabled = false;
  }
}

function renderHostPanelStatus(
  root: HTMLElement | null,
  items: Map<string, RemixHostPanelStatus>,
): void {
  if (!root) {
    return;
  }

  if (items.size === 0) {
    root.hidden = true;
    return;
  }

  root.hidden = false;

  const nodes: HTMLElement[] = [];

  for (const item of items.values()) {
    const label = document.createElement("dt");
    const text = document.createElement("dd");
    label.textContent = item.label;
    text.textContent = item.text;
    nodes.push(label, text);
  }

  root.replaceChildren(...nodes);
}
