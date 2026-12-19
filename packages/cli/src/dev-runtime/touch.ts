/** Present only in the browser window opened by `remix-cli dev --open`. */
const TOUCH_BINDING = "__remixDevTouch";

/** Lets the CLI turn mouse input into touch input for this window. */
export function installTouchMode(onChange: () => void): void {
  const toggle = document.querySelector<HTMLInputElement>("[data-touch]")!;
  const hint = document.querySelector<HTMLElement>("[data-touch-hint]")!;
  const setTouch: ((enabled: string) => void) | undefined = Reflect.get(
    globalThis,
    TOUCH_BINDING,
  );

  const coarse = matchMedia("(pointer: coarse)");
  toggle.checked = coarse.matches;
  toggle.disabled = !setTouch;
  hint.hidden = !!setTouch || coarse.matches;
  if (!setTouch) return;

  coarse.addEventListener("change", () => {
    toggle.checked = coarse.matches;
    onChange();
  });
  toggle.onchange = () => setTouch(String(toggle.checked));
}
