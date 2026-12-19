<script lang="ts">
  import {
    ID_PATTERN,
    usbDeviceId,
    type AdbDevice,
    type AdbDeviceInfo,
    type OperationResult,
  } from "../../shared/protocol";
  import ProvisionQr from "./ProvisionQr.svelte";
  import QrCode from "@lucide/svelte/icons/qr-code";
  import Cable from "@lucide/svelte/icons/cable";
  import Badge from "../components/Badge.svelte";
  import { errorText, USB } from "../lib/format";
  import { api, store } from "../lib/store.svelte";

  let qr = $state(false);
  let info = $state<Record<string, AdbDeviceInfo>>({});
  let selected = $state<string[]>([]);
  const targets = $derived(
    selected.filter((serial) =>
      store.adb.devices.some(
        (d) => d.serial === serial && d.state === "device",
      ),
    ),
  );
  function switchMode(showQr: boolean) {
    if (qr === showQr) return;
    qr = showQr;
    deviceOwner = false;
    provisionFor = null;
    form.password = "";
    selected = [];
    info = {};
  }
  function checkInstallation() {
    switchMode(false);
    const connected = store.adb.devices.filter(
      (device) => device.state === "device",
    );
    if (connected.length === 1) void inspect(connected[0].serial);
    else
      store.toast(
        "info",
        connected.length
          ? "확인할 기기에서 정보 버튼을 누르세요."
          : "USB 디버깅을 허용한 뒤 기기를 연결하세요.",
      );
  }
  let inspecting = $state<string | null>(null);
  let provisionFor = $state<AdbDevice | null>(null);
  let form = $state({
    deviceId: "",
    groupId: "",
    deviceName: "",
    username: "",
    password: "",
  });

  const brokerUrl = $derived(store.settings?.broker.url ?? "");
  const loopbackBroker = $derived(
    /^\w+:\/\/(localhost|127\.|\[::1\])/i.test(brokerUrl),
  );
  const formError = $derived(
    !ID_PATTERN.test(form.deviceId)
      ? "기기 ID는 영문, 숫자, . _ - 만 사용할 수 있습니다."
      : !ID_PATTERN.test(form.groupId)
        ? "그룹 ID는 영문, 숫자, . _ - 만 사용할 수 있습니다."
        : !form.deviceName.trim()
          ? "기기 이름을 입력하세요."
          : "",
  );

  async function inspect(serial: string) {
    inspecting = serial;
    try {
      info[serial] = await api.inspectAdbDevice(serial);
    } catch (error) {
      store.toast("bad", errorText(error));
    } finally {
      inspecting = null;
    }
  }

  async function run(label: string, task: () => Promise<OperationResult>) {
    try {
      const result = await task();
      if (result.ok) store.toast("ok", `${label} 완료`);
      else store.toast("bad", `${label} 실패: ${result.error}`);
    } catch (error) {
      store.toast("bad", errorText(error));
    }
  }

  function openProvision(device: AdbDevice) {
    provisionFor = device;
    requestAnimationFrame(() => {
      document.querySelector("#provision")?.scrollIntoView({ block: "start" });
      document.querySelector<HTMLInputElement>("#provision input")?.focus();
    });
    form = {
      deviceId: usbDeviceId(device.serial),
      groupId: "",
      deviceName: device.model ?? device.serial,
      username: "",
      password: "",
    };
  }

  async function provision(event: SubmitEvent) {
    event.preventDefault();
    if (!provisionFor || formError) return;
    const serial = provisionFor.serial;
    await run("기기 등록", () => api.provision({ serial, ...form }));
    form.password = "";
  }

  let deviceOwner = $state(false);

  function installHost(serial: string) {
    const owner = deviceOwner;
    if (
      owner &&
      !confirm(
        `${serial}을 Device Owner로 설정합니다. 초기화된 전용 기기가 맞습니까?`,
      )
    )
      return;
    deviceOwner = false;
    void run("호스트 설치", () => api.installHost(serial, owner)).then(() =>
      inspect(serial),
    );
  }

  function progress(serial: string): string {
    const job = store.jobs[serial];
    if (!job) return "";
    if (job.phase === "uploading" && job.total)
      return `업로드 ${Math.round(((job.transferred ?? 0) / job.total) * 100)}%`;
    return PHASES[job.phase] ?? job.phase;
  }

  const PHASES: Record<string, string> = {
    mounted: "실행 확인",
    needsConfiguration: "설정 필요",
    installed: "설치 완료 · 실행 미확인",
    starting: "시작 중",
    hashing: "해시 계산 중",
    installing: "설치 중",
    done: "완료",
    failed: "실패",
  };
</script>

<div class="stack">
  <header class="row">
    <h1>ADB · 배포</h1>
    <span class="spacer"></span>
    {#if !qr && targets.length > 0}<button
        class="primary"
        disabled={!targets.length}
        onclick={() => {
          if (
            confirm(targets.join(", ") + " 기기에 같은 프로젝트를 배포할까요?")
          )
            void run("일괄 배포", () => api.deployPackage([...targets]));
        }}>선택한 {targets.length}대 배포</button
      >
    {/if}
  </header>
  <div class="mode">
    <button aria-pressed={!qr} onclick={() => switchMode(false)}
      ><Cable size={17} />USB 연결</button
    >
    <button aria-pressed={qr} onclick={() => switchMode(true)}
      ><QrCode size={17} />QR 설치</button
    >
  </div>
  {#if qr}
    <ProvisionQr close={checkInstallation} />
  {:else}
    {#if !store.adb.adbPath}<span class="sub small"
        >{store.adb.error
          ? "설정 → ADB에서 adb.exe를 선택하세요."
          : "ADB 탐색 중"}</span
      >{/if}
    {#if store.adb.error}<div class="notice bad">{store.adb.error}</div>{/if}

    <details>
      <summary>호스트 설치 옵션</summary>
      <label
        ><input type="checkbox" bind:checked={deviceOwner} /> Device Owner로 등록
        (초기화한 전용 기기만)</label
      >
    </details>
    <section class="panel">
      <header>
        <h2>연결된 Android 기기</h2>
        <span class="sub small">USB 디버깅을 허용하면 자동으로 표시됩니다.</span
        >
      </header>
      {#if store.adb.devices.length === 0}
        <div class="empty">
          연결된 기기가 없습니다. 초기화한 기기는 QR 설치로 시작하세요.
        </div>
      {:else}
        <div class="devices">
          {#each store.adb.devices as device (device.serial)}
            {@const detail = info[device.serial]}
            {@const job = store.jobs[device.serial]}
            {@const ready = device.state === "device"}
            {@const usb = store.snapshot.usb[device.serial]}
            {@const managed = store.snapshot.devices.find(
              (d) => d.serial === device.serial,
            )}
            <article>
              <header class="row">
                {#if store.adb.devices.length > 1}
                  <input
                    type="checkbox"
                    aria-label={device.serial + " 배포 대상 선택"}
                    value={device.serial}
                    bind:group={selected}
                    disabled={!ready}
                  />
                {/if}
                <strong>{device.model ?? device.serial}</strong>
                {#if device.model}<span class="mono sub">{device.serial}</span
                  >{/if}
                <span class="spacer"></span>
                <Badge
                  tone={ready ? "ok" : "warn"}
                  label={ready
                    ? "연결됨"
                    : device.state === "unauthorized"
                      ? "승인 대기"
                      : device.state}
                />
              </header>
              <div class="small sub">
                {#if detail}
                  {detail.remix.installed
                    ? `Host ${detail.remix.versionName ?? ""}`
                    : "미설치"}
                  {detail.remix.running ? " · 실행 중" : ""}
                  <div class="sub">
                    Android {detail.androidVersion ?? "?"} · {detail.deviceOwner
                      ? detail.deviceOwner.startsWith("com.fainthit.remix/")
                        ? "Device Owner 등록됨"
                        : `다른 소유자 ${detail.deviceOwner}`
                      : "Device Owner 없음"}
                  </div>
                {/if}
                {#if job}
                  <span
                    class:tone-bad={job.phase === "failed"}
                    class:tone-ok={job.phase === "done"}
                    >{progress(device.serial)}</span
                  >
                  {#if job.phase === "uploading" && job.total}<div class="bar">
                      <span
                        style:width="{((job.transferred ?? 0) / job.total) *
                          100}%"
                      ></span>
                    </div>{/if}
                  {#if job.error}<div class="tone-bad">{job.error}</div>{/if}
                {/if}
              </div>
              {#if ready && usb}<div class="small sub">{USB[usb]}</div>{/if}
              <div class="row actions">
                <button
                  class="small"
                  disabled={usb !== "connected" || !managed}
                  onclick={() => managed && store.open(managed.deviceId)}
                  >제어</button
                >
                <button
                  class="small"
                  disabled={!ready || inspecting === device.serial}
                  onclick={() => inspect(device.serial)}
                  >{inspecting === device.serial ? "확인 중…" : "정보"}</button
                >
                <button
                  class="small"
                  disabled={!ready}
                  onclick={() => installHost(device.serial)}>호스트 설치</button
                >
                <button
                  class="small"
                  disabled={!ready}
                  onclick={() => openProvision(device)}>기기 등록</button
                >
                <button
                  class="small"
                  disabled={!ready}
                  onclick={() =>
                    run("패키지 배포", () => api.deployPackage(device.serial))}
                  >배포</button
                >
              </div>
            </article>
          {/each}
        </div>
      {/if}
    </section>

    {#if provisionFor}
      <section class="panel" id="provision">
        <header>
          <h2>기기 등록 · {provisionFor.serial}</h2>
          <button class="ghost" onclick={() => (provisionFor = null)}
            >닫기</button
          >
        </header>
        <form class="stack" onsubmit={provision}>
          <div class="fields">
            <label class="field"
              >기기 ID<input class="mono" bind:value={form.deviceId} /></label
            >
            <label class="field"
              >그룹 ID<input class="mono" bind:value={form.groupId} /></label
            >
            <label class="field"
              >기기 이름<input bind:value={form.deviceName} /></label
            >
            <label class="field"
              >기기용 MQTT 사용자<input
                bind:value={form.username}
                aria-label="기기용 MQTT 사용자"
                autocomplete="off"
              /></label
            >
            <label class="field"
              >기기용 MQTT 비밀번호<input
                type="password"
                bind:value={form.password}
                aria-label="기기용 MQTT 비밀번호"
                autocomplete="new-password"
              /></label
            >
          </div>
          <p class="sub small">
            브로커 <span class="mono">{brokerUrl}</span> · 사이트
            <span class="mono">{store.settings?.broker.siteId}</span>
          </p>
          {#if loopbackBroker}<div class="notice warn">
              브로커 주소가 localhost입니다. Android 기기에서는 이 주소로 접속할
              수 없습니다.
            </div>{/if}
          {#if !form.password}<div class="notice warn">
              매니저 계정은 기기에 복사되지 않습니다. 기기별 계정과 ACL 사용을
              권장합니다.
            </div>{/if}
          {#if formError}<div class="notice bad">{formError}</div>{/if}
          <div class="row">
            <button class="primary" type="submit" disabled={Boolean(formError)}
              >기기에 등록</button
            >
          </div>
        </form>
      </section>
    {/if}
  {/if}
</div>

<style>
  .mode {
    display: flex;
    gap: 22px;
    border-bottom: 1px solid var(--line);
  }
  .mode button {
    border: 0;
    border-radius: 0;
    border-bottom: 2px solid transparent;
    color: var(--sub);
    padding: 6px 1px 12px;
  }
  .mode button[aria-pressed="true"] {
    color: var(--accent);
    border-color: currentColor;
  }
  details {
    color: var(--sub);
    font-size: 13px;
  }
  details label {
    display: flex;
    gap: 8px;
    padding: 12px 0 0;
  }
  .devices {
    display: grid;
    gap: 12px;
  }
  article {
    background: var(--device-surface);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 13px 16px;
    overflow-wrap: anywhere;
  }
  article strong {
    font-size: 17px;
  }
  article .small.sub:not(:empty) {
    margin-top: 8px;
  }
  .actions {
    margin-top: 14px;
  }
  .actions button:last-child {
    color: var(--accent);
  }

  .panel {
    padding-top: 3px;
  }
  .panel header {
    margin-bottom: 16px;
  }
  .panel form .notice {
    margin: 0;
  }
  .actions {
    justify-content: flex-start;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr));
    gap: 12px;
  }
</style>
