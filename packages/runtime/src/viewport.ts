import type { RemixKeyboardStatus } from "@remixapp/sdk";

/**
 * Maps the Host area to the CSS pixels seen by the project.
 *
 * With a design width, the project is laid out at exactly that width and scaled
 * to fill the Host area. Without one, both use the same pixels.
 */
export class ProjectViewport {
  constructor(
    private readonly host: HTMLElement,
    private readonly designWidth?: number,
  ) {}

  /** Host CSS pixels per project CSS pixel. */
  get scale(): number {
    const { width } = this.size;
    return this.designWidth && width > 0 ? width / this.designWidth : 1;
  }

  /** Layout size, which stays the same when the Host area is transformed. */
  private get size(): { width: number; height: number } {
    if (!this.host.clientWidth) return { width: 0, height: 0 };
    const { width, height } = getComputedStyle(this.host);
    return { width: parseFloat(width), height: parseFloat(height) };
  }

  readonly getPixelRatio = (): number => window.devicePixelRatio * this.scale;

  readonly toProjectKeyboard = (
    status: RemixKeyboardStatus,
  ): RemixKeyboardStatus => ({
    ...status,
    height: Math.round(status.height / this.scale),
  });

  /**
   * Keeps the frame filling the Host area until the returned function runs.
   *
   * The Host area clips its overflow because Chromium on Android otherwise
   * treats a scrollable frame that fills the screen as the page itself and
   * lays it out at the width of the Host instead of the design width.
   */
  fit(element: HTMLElement): () => void {
    if (!this.designWidth) return () => undefined;

    const apply = () => {
      const scale = this.scale;
      const { height } = this.size;
      element.style.width = `${this.designWidth}px`;
      element.style.height = `${height / scale}px`;
      element.style.transformOrigin = "0 0";
      element.style.transform = `scale(${scale})`;
    };
    this.host.style.overflow = "hidden";
    const observer = new ResizeObserver(apply);
    observer.observe(this.host);
    apply();
    return () => {
      observer.disconnect();
      this.host.style.overflow = "";
    };
  }
}
