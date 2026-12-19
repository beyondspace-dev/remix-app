import type { RemixScreenOrientation } from "@remixapp/sdk";
import type { RemixProjectManifest } from "@remixapp/sdk/config";

export interface RemixDevHostOptions {
  manifest: RemixProjectManifest;
  /** Same-origin document that hosts the project. */
  frameUrl: string;
  /** Project entry evaluated inside the frame on every mount. */
  moduleUrl: string;
}

export interface RemixDevHostController {
  /** Remounts the project when its last mount failed. */
  recoverProject(): void;
  refreshResources(): void;
  dispose(): Promise<void>;
}

export type DeviceState = {
  screenOn: boolean;
  keepScreenOn: boolean;
  screenHold: boolean;
  autoBrightness: boolean;
  brightness: number;
  screenTimeout: number | undefined;
  orientation: RemixScreenOrientation;
  capturedKeys: Set<string>;
  captureBack: boolean;
};

export type RemixDevOrientationLock =
  | "portrait-primary"
  | "portrait-secondary"
  | "landscape-primary"
  | "landscape-secondary";
