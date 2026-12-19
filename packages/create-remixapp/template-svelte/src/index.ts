import { mount as mountComponent, unmount } from "svelte";
import type { RemixAppMount } from "@remixapp/sdk";
import App from "./App.svelte";

export const mount: RemixAppMount = (container) => {
  const app = mountComponent(App, { target: container });

  return () => {
    void unmount(app);
  };
};
