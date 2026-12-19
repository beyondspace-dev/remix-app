import { REMIX_CONTEXT_KEY, type RemixAppContext } from "@remixapp/sdk";

import type { ProjectViewport } from "./viewport.js";

const LOADER_KEY = "__remixLoadModule";

export interface ProjectFrame {
  readonly window: Window;
  readonly document: Document;
  readonly container: HTMLElement;
  /** Resolves when project code reloads or navigates its own document. */
  readonly navigated: Promise<void>;
  load(url: string): Promise<Record<string, unknown>>;
  focus(): void;
  dispose(): void;
}

/**
 * Creates the document and JavaScript realm owned by one project mount.
 *
 * Modules passed to `load` are evaluated inside the frame, where
 * `@remixapp/sdk/context` finds the given context. Disposing the frame
 * discards their globals, timers, listeners, and browser resources together.
 */
export async function createProjectFrame(
  host: HTMLElement,
  url: string,
  context: RemixAppContext,
  viewport: ProjectViewport,
): Promise<ProjectFrame> {
  const element = document.createElement("iframe");
  element.title = "remixApp project";
  element.style.cssText = "display:block;width:100%;height:100%;border:0";
  element.src = url;
  const release = viewport.fit(element);

  await new Promise<void>((resolve) => {
    element.addEventListener("load", () => resolve(), { once: true });
    host.replaceChildren(element);
  });

  const frameWindow = element.contentWindow;
  const frameDocument = element.contentDocument;
  if (!frameWindow || !frameDocument) {
    release();
    element.remove();
    throw new Error("Project frame is not accessible");
  }

  const navigated = new Promise<void>((resolve) => {
    element.addEventListener("load", () => resolve(), { once: true });
  });

  const style = frameDocument.createElement("style");
  style.textContent =
    "html,body,[data-remix-project-mount]{height:100%}body{margin:0}";
  const loader = frameDocument.createElement("script");
  loader.textContent = `window.${LOADER_KEY}=(url)=>import(url)`;
  frameDocument.head.prepend(style, loader);

  const realm = frameWindow as unknown as Record<string, unknown>;
  const load = realm[LOADER_KEY] as ProjectFrame["load"];
  delete realm[LOADER_KEY];
  loader.remove();

  Object.defineProperty(frameWindow, REMIX_CONTEXT_KEY, { value: context });

  const container = frameDocument.createElement("div");
  container.setAttribute("data-remix-project-mount", "");
  frameDocument.body.append(container);

  return {
    window: frameWindow,
    document: frameDocument,
    container,
    navigated,
    load,
    focus: () => element.focus(),
    dispose() {
      release();
      element.remove();
    },
  };
}
