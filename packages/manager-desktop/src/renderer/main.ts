import { mount } from "svelte";

import App from "./App.svelte";
import { store } from "./lib/store.svelte";
import "./styles.css";

store
  .init()
  .catch((error: unknown) => console.error(error))
  .finally(() => mount(App, { target: document.getElementById("app")! }));
