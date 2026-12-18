import { mount as mountComponent, unmount } from "svelte";
import type { RemixAppMount } from "@remixapp/sdk";
import App from "./App.svelte";

export const mount: RemixAppMount = (container, context) => {
  const app = mountComponent(App, {
    target: container,
    props: {
      name: context.project.name,
      version: context.project.version,
    },
  });

  return () => {
    void unmount(app);
  };
};
