/// <reference types="vite/client" />
import type { ManagerApi } from "../shared/protocol";

declare global {
  interface Window {
    manager: ManagerApi;
  }
}

export {};
