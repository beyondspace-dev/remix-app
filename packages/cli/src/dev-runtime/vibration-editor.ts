import { vibrationPattern } from "@remixapp/sdk";
import type { DevVibration } from "./vibration.js";

const STORAGE_KEY = "remix:dev:vibration-editor";
const COPIED_MS = 1500;

/** Explains why the text is not a vibration pattern, if it is not. */
export function vibrationTextError(text: string): string {
  const invalid = /[^\da-f_\s]/iu.exec(text)?.[0];
  if (invalid) {
    return `"${invalid}" 문자는 쓸 수 없습니다. 0~9, a~f, _만 입력하세요.`;
  }
  return /[1-9a-f]/i.test(text) ? "" : "진동할 글자를 하나 이상 입력하세요.";
}

export function vibrationCode(
  text: string,
  frameMs: number,
  repeat: boolean,
): string {
  const options = repeat ? `{ frameMs: ${frameMs}, repeat: true }` : frameMs;
  return `vibrationPattern(${JSON.stringify(text.trim())}, ${options})`;
}

/** Connects the pattern editor, which stays closed until it is needed. */
export function installVibrationEditor(vibration: DevVibration): void {
  const find = <T extends HTMLElement>(name: string) =>
    document.querySelector<T>(`[data-vibration-${name}]`)!;
  const form = find<HTMLFormElement>("editor");
  const toggle = find<HTMLButtonElement>("edit");
  const text = find<HTMLInputElement>("pattern");
  const frame = find<HTMLInputElement>("frame");
  const repeat = find<HTMLInputElement>("repeat");
  const playButton = find<HTMLButtonElement>("play");
  const copyButton = find<HTMLButtonElement>("copy");
  let playing = false;
  let copyTimer: number | undefined;

  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  text.value = saved.text ?? text.value;
  frame.value = saved.frame ?? frame.value;
  repeat.checked = saved.repeat ?? false;

  const save = () =>
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        text: text.value,
        frame: frame.value,
        repeat: repeat.checked,
        open: !form.hidden,
      }),
    );
  const validate = () =>
    text.setCustomValidity(vibrationTextError(text.value));
  const setOpen = (open: boolean) => {
    form.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
  };
  const setPlaying = (next: boolean) => {
    playing = next;
    playButton.textContent = playing ? "정지" : "재생";
  };
  const play = () => {
    vibration.play(
      vibrationPattern(text.value, {
        frameMs: frame.valueAsNumber,
        repeat: repeat.checked,
      }),
      () => setPlaying(false),
    );
    setPlaying(true);
  };

  toggle.onclick = () => {
    setOpen(form.hidden);
    save();
    if (!form.hidden) text.focus();
    else if (playing) vibration.stop();
  };
  form.oninput = () => {
    validate();
    save();
    if (playing && form.checkValidity()) play();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    play();
  };
  playButton.onclick = (event) => {
    if (!playing) return;
    event.preventDefault();
    vibration.stop();
  };
  copyButton.onclick = async () => {
    if (!form.reportValidity()) return;
    const code = vibrationCode(
      text.value,
      frame.valueAsNumber,
      repeat.checked,
    );
    try {
      await navigator.clipboard.writeText(code);
      copyButton.textContent = "복사됨";
    } catch {
      copyButton.textContent = "복사 실패";
    }
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyButton.textContent = "복사";
    }, COPIED_MS);
  };

  validate();
  setOpen(saved.open ?? false);
}
