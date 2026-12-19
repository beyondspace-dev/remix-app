import type { RemixScreenOrientation } from "@remixapp/sdk";

export interface DeviceViewState {
  width: number;
  height: number;
  /** Uses the whole preview area instead of a device size. */
  fill: boolean;
  /** Fits the preview area without enlarging, or a fixed scale. */
  zoom: "fit" | number;
}

export interface Size {
  width: number;
  height: number;
}

export interface DeviceView {
  setOrientation(orientation: RemixScreenOrientation): void;
}

const STORAGE_KEY = "remix:dev:view";
const MIN_SIZE = 200;
const MAX_SIZE = 4000;
const DEFAULT_VIEW: DeviceViewState = {
  width: 360,
  height: 800,
  fill: false,
  zoom: "fit",
};

/** Resolves the CSS size and the preview scale of the simulated device. */
export function layoutDevice(
  view: DeviceViewState,
  landscape: boolean,
  area: Size,
): Size & { scale: number } {
  if (view.fill) return { ...area, scale: 1 };
  const width = landscape ? view.height : view.width;
  const height = landscape ? view.width : view.height;
  const scale =
    view.zoom === "fit"
      ? Math.min(1, area.width / width, area.height / height)
      : view.zoom;
  return { width, height, scale };
}

/** Connects the device toolbar to the size of the project preview. */
export function installDeviceView(): DeviceView {
  const find = <T extends HTMLElement>(name: string) =>
    document.querySelector<T>(`[data-view-${name}]`)!;
  const stage = find("stage");
  const box = find("box");
  const device = find("device");
  const preset = find<HTMLSelectElement>("preset");
  const width = find<HTMLInputElement>("width");
  const height = find<HTMLInputElement>("height");
  const zoom = find<HTMLSelectElement>("zoom");
  const rotate = find<HTMLButtonElement>("rotate");
  const fitOption = zoom.options[0];

  const view = readView();
  let landscape = false;
  let custom = false;

  const render = () => {
    const frame = box.parentElement!;
    stage.classList.toggle("fill", view.fill);
    stage.style.overflow = view.fill || view.zoom === "fit" ? "hidden" : "auto";
    const area = {
      width: Math.max(
        1,
        stage.clientWidth - frame.offsetWidth + box.offsetWidth,
      ),
      height: Math.max(
        1,
        stage.clientHeight - frame.offsetHeight + box.offsetHeight,
      ),
    };
    const layout = layoutDevice(view, landscape, area);
    box.style.width = `${layout.width * layout.scale}px`;
    box.style.height = `${layout.height * layout.scale}px`;
    device.style.width = `${layout.width}px`;
    device.style.height = `${layout.height}px`;
    device.style.transform = layout.scale === 1 ? "" : `scale(${layout.scale})`;

    const size = `${view.width}x${view.height}`;
    const known = [...preset.options].some(({ value }) => value === size);
    preset.value = view.fill ? "fill" : known && !custom ? size : "custom";
    width.value = String(Math.round(layout.width));
    height.value = String(Math.round(layout.height));
    width.disabled = height.disabled = zoom.disabled = view.fill;
    rotate.disabled = view.fill;
    rotate.setAttribute("aria-pressed", String(landscape && !view.fill));
    zoom.value = String(view.zoom);
    fitOption.textContent =
      view.zoom === "fit" ? `맞춤 ${Math.round(layout.scale * 100)}%` : "맞춤";
  };
  const update = (change: Partial<DeviceViewState>) => {
    Object.assign(view, change);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
    render();
  };

  preset.onchange = () => {
    custom = preset.value === "custom";
    if (custom) {
      update({ fill: false });
      width.focus();
      return;
    }
    if (preset.value === "fill") {
      update({ fill: true });
      return;
    }
    const [w, h] = preset.value.split("x").map(Number);
    update({ width: w, height: h, fill: false });
  };
  width.onchange = height.onchange = () => {
    const w = clampSize(
      width.valueAsNumber,
      landscape ? view.height : view.width,
    );
    const h = clampSize(
      height.valueAsNumber,
      landscape ? view.width : view.height,
    );
    update(landscape ? { width: h, height: w } : { width: w, height: h });
  };
  rotate.onclick = () => {
    landscape = !landscape;
    render();
  };
  zoom.onchange = () =>
    update({ zoom: zoom.value === "fit" ? "fit" : Number(zoom.value) });

  new ResizeObserver(render).observe(stage);
  render();

  return {
    setOrientation(orientation) {
      if (orientation === "portrait" || orientation === "reversePortrait") {
        landscape = false;
      } else if (
        orientation === "landscape" ||
        orientation === "reverseLandscape"
      ) {
        landscape = true;
      }
      render();
    },
  };
}

function clampSize(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(value)));
}

/** Starts without a device frame on windows as small as a phone. */
function readView(): DeviceViewState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return {
      width: clampSize(saved.width, DEFAULT_VIEW.width),
      height: clampSize(saved.height, DEFAULT_VIEW.height),
      fill: saved.fill ?? matchMedia("(max-width: 719px)").matches,
      zoom: typeof saved.zoom === "number" ? saved.zoom : DEFAULT_VIEW.zoom,
    };
  } catch {
    return { ...DEFAULT_VIEW };
  }
}
