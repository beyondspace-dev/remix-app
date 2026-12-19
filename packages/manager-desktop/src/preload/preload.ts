import { contextBridge, ipcRenderer } from "electron";

import {
  EVENT_CHANNELS,
  INVOKE_CHANNELS,
  type ManagerApi,
  type ManagerEvents,
} from "../shared/protocol";

const invoke = (channel: string, ...args: unknown[]) =>
  ipcRenderer.invoke(channel, ...args);
const events: readonly string[] = EVENT_CHANNELS;

const api: ManagerApi = {
  getLogs: () => invoke(INVOKE_CHANNELS.getLogs),
  getSettings: () => invoke(INVOKE_CHANNELS.getSettings),
  saveSettings: (input) => invoke(INVOKE_CHANNELS.saveSettings, input),
  connect: () => invoke(INVOKE_CHANNELS.connect),
  disconnect: () => invoke(INVOKE_CHANNELS.disconnect),
  getSnapshot: () => invoke(INVOKE_CHANNELS.getSnapshot),
  sendCommand: (request) => invoke(INVOKE_CHANNELS.sendCommand, request),
  exportReport: () => invoke(INVOKE_CHANNELS.exportReport),
  openPlatformTools: () => invoke(INVOKE_CHANNELS.openPlatformTools),
  hostReleases: () => invoke(INVOKE_CHANNELS.hostReleases),
  pickAdb: () => invoke(INVOKE_CHANNELS.pickAdb),
  getAdbStatus: () => invoke(INVOKE_CHANNELS.getAdbStatus),
  inspectAdbDevice: (serial) =>
    invoke(INVOKE_CHANNELS.inspectAdbDevice, serial),
  provision: (request) => invoke(INVOKE_CHANNELS.provision, request),
  installHost: (serial, setDeviceOwner) =>
    invoke(INVOKE_CHANNELS.installHost, serial, setDeviceOwner),
  deployPackage: (serial) => invoke(INVOKE_CHANNELS.deployPackage, serial),
  on<K extends keyof ManagerEvents>(
    event: K,
    listener: (payload: ManagerEvents[K]) => void,
  ) {
    if (!events.includes(event))
      throw new Error(`Unknown event: ${String(event)}`);
    const handler = (
      _event: Electron.IpcRendererEvent,
      payload: ManagerEvents[K],
    ) => listener(payload);
    ipcRenderer.on(event, handler);
    return () => {
      ipcRenderer.removeListener(event, handler);
    };
  },
};

contextBridge.exposeInMainWorld("manager", api);
