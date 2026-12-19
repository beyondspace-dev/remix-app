import type { RemixAppMount } from "@remixapp/sdk";

const CONTACTS: Record<string, { name: string; message: string }> = {
  "112": { name: "Emergency", message: "Nobody is coming. Find the key yourself." },
  "4815": { name: "Archive", message: "The code you need is hidden under the desk." },
};
const MAX_DIGITS = 12;
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

export const mount: RemixAppMount = (container, context) => {
  const root = document.createElement("main");
  root.className = "phone";

  const display = document.createElement("output");
  display.className = "phone-display";

  const status = document.createElement("p");
  status.className = "phone-status";

  const keypad = document.createElement("div");
  keypad.className = "phone-keypad";

  const actions = document.createElement("div");
  actions.className = "phone-actions";

  const deleteButton = createButton("⌫", "phone-delete");
  const callButton = createButton("Call", "phone-call");

  let digits = "";
  let stopTimer: (() => void) | undefined;

  const render = (message = "") => {
    display.textContent = digits || " ";
    status.textContent = message;
    root.classList.toggle("in-call", stopTimer !== undefined);
    callButton.textContent = stopTimer ? "End" : "Call";
    deleteButton.disabled = stopTimer !== undefined || digits.length === 0;
  };

  const press = (key: string) => {
    if (stopTimer || digits.length >= MAX_DIGITS) {
      return;
    }

    digits += key;
    render();
  };

  const hangUp = () => {
    stopTimer?.();
    stopTimer = undefined;
    digits = "";
    render("Call ended");
  };

  const call = () => {
    if (stopTimer) {
      hangUp();
      return;
    }

    if (!digits) {
      return;
    }

    const contact = CONTACTS[digits];

    if (!contact) {
      digits = "";
      render("The number you dialed is not in service");
      return;
    }

    let seconds = 0;
    const label = () =>
      `${contact.name} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}\n${contact.message}`;

    stopTimer = context.lifecycle.setInterval(() => {
      seconds += 1;
      status.textContent = label();
    }, 1000);
    render(label());
  };

  for (const key of KEYS) {
    const button = createButton(key, "phone-key");
    button.addEventListener("click", () => press(key));
    keypad.append(button);
  }

  deleteButton.addEventListener("click", () => {
    digits = digits.slice(0, -1);
    render();
  });
  callButton.addEventListener("click", call);

  actions.append(deleteButton, callButton);
  root.append(display, status, keypad, actions);
  container.append(root);
  render();

  return () => {
    stopTimer?.();
    root.remove();
  };
};

function createButton(label: string, className: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  return button;
}
