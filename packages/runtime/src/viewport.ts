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
    const { width } = this.host.getBoundingClientRect();
    return this.designWidth && width > 0 ? width / this.designWidth : 1;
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
      const { height } = this.host.getBoundingClientRect();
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
