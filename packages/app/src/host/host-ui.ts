import "./host-ui.css";
import { RemixCore } from "@remixapp/core";
import hostUiHtml from "./host-ui.html?raw";

const HostUiDataMap = {
  projectTitle: "project-title",
  hostStatus: "host-status",
  projectContainer: "project-container",
  projectImportButton: "import-project",
  mainActions: "main-actions",
  installActions: "install-actions",
  resetButton: "reset",
  rollbackButton: "rollback",
  retryButton: "retry",
  hostExitButton: "exit-app",
  projectPanelStatus: "project-panel-status",
  projectPanelButtons: "project-panel-buttons",
  projectFlows: "project-flows",
  hostInfo: "host-info",
  installDetails: "install-details",
  installPath: "install-path",
  policyDetails: "policy-details",
  hostPolicyInfo: "policy-info",
  hostErrorInfo: "error-info",
  projectConstantsSection: "project-constants",
  projectConstantsForm: "project-constants-form",
  projectConstantsFields: "project-constants-fields",
  projectConstantsResetButton: "project-constants-reset",
  projectConstantsSaveButton: "project-constants-save",
  projectConstantsError: "project-constants-error",
} as const;

type HostUiNodes = {
  [k in keyof typeof HostUiDataMap]: k extends `${string}Button`
    ? HTMLButtonElement
    : k extends `${string}Form`
      ? HTMLFormElement
      : HTMLElement;
};

export type HostUi = HostUiNodes & {
  isAdminVisible(): boolean;
  showAdminPage(): void;
  showProjectPage(): void;
  toggleAdminPage(): void;
};

export interface HostUiOptions {
  onProjectShown(): void;
}

export function createHostUi(
  root: HTMLElement,
  options: HostUiOptions,
): HostUi {
  root.innerHTML = hostUiHtml;

  const hostAdmin = root.querySelector<HTMLElement>("[data-host-admin]");

  if (!hostAdmin) throw new Error("Missing Host admin elements");

  const nodes = Object.fromEntries(
    Object.entries(HostUiDataMap).map(([k, d]) => {
      const n = root.querySelector<HTMLElement>(`[data-${d}]`);
      if (!n) throw new Error("Missing Host project elements");
      return [k, n];
    }),
  ) as HostUiNodes;

  const watchdog = root.querySelector<HTMLInputElement>("[data-watchdog]")!;
  const boot = root.querySelector<HTMLInputElement>("[data-boot]")!;
  void RemixCore.recoveryOptions({}).then((options) => {
    watchdog.checked = options.watchdog;
    boot.checked = options.boot;
  });
  watchdog.onchange = boot.onchange = () =>
    void RemixCore.recoveryOptions({
      watchdog: watchdog.checked,
      boot: boot.checked,
    });
  const combo = root.querySelector<HTMLSelectElement>("[data-combo]")!;
  combo.value = localStorage.getItem("remix-admin-keys") ?? "both";
  combo.onchange = () => localStorage.setItem("remix-admin-keys", combo.value);
  root.querySelector<HTMLButtonElement>("[data-pin]")!.onclick = async () => {
    const { granted } = await RemixCore.adminAccess({ change: true });
    nodes.hostStatus.textContent = granted
      ? "PIN 설정을 저장했습니다"
      : "PIN을 바꾸지 않았습니다";
  };
  root.querySelector<HTMLButtonElement>("[data-close]")!.onclick = () =>
    ui.showProjectPage();
  let idle = 0;
  let entering = false;
  const refresh = () => {
    clearTimeout(idle);
    if (!hostAdmin.hidden)
      idle = window.setTimeout(() => ui.showProjectPage(), 120000);
  };
  for (const type of ["pointerdown", "input", "keydown"])
    hostAdmin.addEventListener(type, refresh);
  const ui = {
    ...nodes,
    isAdminVisible: () => !hostAdmin.hidden,
    async showAdminPage() {
      if (entering || !hostAdmin.hidden) return;
      entering = true;
      try {
        if (!(await RemixCore.adminAccess({})).granted) return;
        await RemixCore.managementUpdate({ adminVisible: true });
        (document.activeElement as HTMLElement | null)?.blur();
        hostAdmin.hidden = false;
        hostAdmin.scrollTop = 0;
        ui.projectContainer.hidden = true;
        refresh();
      } finally {
        entering = false;
      }
    },
    showProjectPage() {
      if (nodes.resetButton.disabled && !hostAdmin.hidden) return;
      clearTimeout(idle);
      hostAdmin.hidden = true;
      void RemixCore.managementUpdate({ adminVisible: false });
      ui.projectContainer.hidden = false;
      options.onProjectShown();
    },
    toggleAdminPage() {
      if (ui.isAdminVisible()) {
        ui.showProjectPage();
        return;
      }

      ui.showAdminPage();
    },
  };
  return ui;
}
