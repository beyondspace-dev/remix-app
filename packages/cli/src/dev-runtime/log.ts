const MAX_ROWS = 300;

export type DevLog = (type: string, detail?: unknown, failed?: boolean) => void;

/**
 * Writes the newest entry first, counts repeated entries, and keeps them across
 * project resets.
 */
export function installDevLog(): DevLog {
  const list = document.querySelector<HTMLElement>("[data-log]")!;
  const clear = document.querySelector<HTMLButtonElement>("[data-log-clear]")!;
  clear.onclick = () => list.replaceChildren();

  let last = "";
  let count = 0;
  return (type, detail, failed = false) => {
    const row = document.createElement("li");
    const time = document.createElement("time");
    const name = document.createElement("b");
    const text = document.createElement("span");
    time.textContent = new Date().toTimeString().slice(0, 8);
    name.textContent = type;
    text.textContent =
      detail === undefined
        ? ""
        : typeof detail === "string"
          ? detail
          : (JSON.stringify(detail) ?? "");
    const entry = `${type} ${text.textContent}`;
    count = entry === last && list.firstElementChild ? count + 1 : 1;
    last = entry;
    if (count > 1) {
      name.textContent += ` ×${count}`;
      list.firstElementChild?.remove();
    }
    row.classList.toggle("bad", failed);
    row.append(time, name, text);
    list.prepend(row);
    while (list.childElementCount > MAX_ROWS) list.lastElementChild?.remove();
  };
}
