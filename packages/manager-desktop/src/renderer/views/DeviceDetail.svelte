<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Battery from "@lucide/svelte/icons/battery";
  import BatteryCharging from "@lucide/svelte/icons/battery-charging";
  import Crosshair from "@lucide/svelte/icons/crosshair";
  import Eye from "@lucide/svelte/icons/eye";
  import Moon from "@lucide/svelte/icons/moon";
  import RefreshCw from "@lucide/svelte/icons/refresh-cw";
  import Sun from "@lucide/svelte/icons/sun";
  import X from "@lucide/svelte/icons/x";
  import { channelOf, isRecord, type DeviceView } from "../../shared/protocol";
  import Badge from "../components/Badge.svelte";
  import ConstantsEditor from "../components/ConstantsEditor.svelte";
  import CommandForm from "../components/CommandForm.svelte";
  import {
    ago,
    commandStatus,
    flowsOf,
    json,
    num,
    percent,
    READINESS,
    sessionId,
    str,
    time,
    WEBVIEW_RESPONSE,
    webViewOf,
  } from "../lib/format";
  import { deviceName, store } from "../lib/store.svelte";

  let { device }: { device: DeviceView } = $props();

  type TabId = "control" | "project" | "diag";
  const tabs: { id: TabId; label: string }[] = [
    { id: "control", label: "제어" },
    { id: "project", label: "프로젝트 설정 · 명령" },
    { id: "diag", label: "진단 · 기록" },
  ];
  const prefix = "device-detail";

  let dialog: HTMLDialogElement;
  let tab = $state<TabId>("control");
  let pressedOnBackdrop = false;

  const id = $derived(device.deviceId);
  const ready = $derived(
    store.settings?.role !== "viewer" && device.readiness === "ready",
  );
  const readiness = $derived(READINESS[device.readiness]);
  const history = $derived(
    store.snapshot.history
      .filter((record) => record.deviceId === id)
      .slice(0, 15),
  );
  const failures = $derived(history.filter(isFailure));
  const logs = $derived(
    store.logs.filter((entry) => entry.deviceId === id).slice(0, 80),
  );
  const constants = $derived(store.latest(id, "project.constants.get"));
  const save = $derived(store.latest(id, "project.constants.set"));
  const adminPin = $derived(
    typeof device.device.adminPin === "boolean"
      ? device.device.adminPin
      : undefined,
  );
  const pinCommand = $derived(
    store.snapshot.history.find(
      (record) =>
        record.deviceId === id && record.type.startsWith("device.adminPin."),
    ),
  );
  const pinEditable = $derived(
    ready && store.settings?.role === "admin" && adminPin !== undefined,
  );
  const requiresRefresh = $derived(
    save &&
      constants &&
      save.issuedAt >= constants.issuedAt &&
      save.status !== "failed" &&
      save.status !== "error",
  );
  const preview = $derived(store.latest(id, "host.preview")?.result);
  const diagnostics = $derived(store.latest(id, "host.diagnostics"));
  const hostLogs = $derived(store.latest(id, "host.getLogs"));
  const projectState = $derived(store.latest(id, "project.getState"));
  const diagnosticRecords = $derived([
    { label: "진단 정보", record: diagnostics },
    { label: "호스트 로그", record: hostLogs },
  ]);

  let brightness = $state(untrack(() => num(device.device.brightness) ?? 0.5));
  let volume = $state(untrack(() => num(device.device.volume) ?? 0.5));
  let nextSession = $state(
    untrack(() => sessionId(str(device.device.groupId) ?? device.deviceId)),
  );
  let newPin = $state("");
  let selectedCapability = $state("");
  const capability = $derived(
    device.capabilities.find((spec) => spec.type === selectedCapability),
  );

  const constantsResult = $derived(
    constants && isRecord(constants.result) ? constants.result : undefined,
  );

  const webView = $derived(webViewOf(device));
  const battery = $derived(num(device.device.battery));
  const charging = $derived(device.device.charging === true);
  const batteryLow = $derived(battery !== undefined && battery < 0.2);
  const currentSession = $derived(
    device.runtime.sessionState === "running"
      ? str(device.runtime.sessionId)
      : undefined,
  );
  const flows = $derived(
    device.runtime.status === "mounted" ? flowsOf(device.runtime.flows) : [],
  );
  const screenLabel = $derived(
    device.device.interactive === true
      ? "켜짐"
      : device.device.interactive === false
        ? "꺼짐"
        : "—",
  );

  function isFailure(record: { status: string; error?: string }) {
    return Boolean(record.error) || commandStatus(record.status).tone === "bad";
  }

  function close() {
    store.selectedId = null;
  }

  function send(type: string, args: Record<string, unknown> = {}) {
    return store.sendTo(id, type, args);
  }

  function confirmSend(text: string, type: string) {
    if (confirm(text)) void send(type);
  }

  function setPin(event: SubmitEvent) {
    event.preventDefault();
    void send("device.adminPin.set", { pin: newPin });
    newPin = "";
  }

  function applyConstants(overrides: Record<string, string>) {
    const projectId =
      str(constantsResult?.projectId) ?? str(device.runtime.projectId);
    if (!projectId || constantsResult?.revision === undefined) {
      store.toast(
        "warn",
        "먼저 상수를 조회해 프로젝트 ID와 리비전을 확인하세요.",
      );
      return;
    }
    void send("project.constants.set", {
      projectId,
      revision: constantsResult.revision,
      overrides,
    });
  }

  async function selectTab(next: TabId, focus = false) {
    tab = next;
    if (!focus) return;
    await tick();
    document.getElementById(`${prefix}-tab-${next}`)?.focus();
  }

  function onTabKey(event: KeyboardEvent) {
    const index = tabs.findIndex((t) => t.id === tab);
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    void selectTab(tabs[next].id, true);
  }

  function onCancel(event: Event) {
    event.preventDefault();
    close();
  }

  function onPointerDown(event: PointerEvent) {
    pressedOnBackdrop = event.target === dialog;
  }

  function onClick(event: MouseEvent) {
    if (pressedOnBackdrop && event.target === dialog) close();
    pressedOnBackdrop = false;
  }

  onMount(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialog.showModal();
    document.getElementById(`${prefix}-tab-${tab}`)?.focus();
    return () => {
      if (dialog?.open) dialog.close();
      if (opener?.isConnected) opener.focus();
    };
  });

  const deviceFields = $derived([
    ["기기 이름", str(device.device.deviceName)],
    ["연결 방식", device.serial ? `USB (${device.serial})` : "브로커"],
    ["테마", store.themeName(device)],
    ["등록 그룹 ID", str(device.device.groupId)],
    [
      "배터리",
      `${percent(device.device.battery)}${charging ? " (충전 중)" : ""}`,
    ],
    ["화면", screenLabel],
    [
      "밝기 / 볼륨",
      `${percent(device.device.brightness)} / ${percent(device.device.volume)}`,
    ],
    [
      "관리자 PIN",
      adminPin === undefined ? "확인 불가" : adminPin ? "설정됨" : "없음",
    ],
    ["호스트 버전", str(device.device.hostVersion)],
    [
      "WebView 버전",
      webView.version
        ? `${webView.version}${webView.outdated ? " (구버전)" : ""}`
        : "확인 불가",
    ],
    ["Android", str(device.device.androidVersion)],
    ["부트 ID", device.presenceBootId],
    ["마지막 하트비트", ago(device.lastHeartbeatAt, store.snapshot.now)],
    ["마지막 수신", ago(device.lastSeenAt, store.snapshot.now)],
  ]);
  const runtimeFields = $derived([
    ["상태", str(device.runtime.status)],
    ["화면 응답", WEBVIEW_RESPONSE[str(device.runtime.webview) ?? ""]],
    ["Activity", str(device.runtime.activity)],
    ["프로젝트", str(device.runtime.projectId)],
    ["버전", str(device.runtime.version)],
    ["세션", currentSession],
    ["런타임 ID", str(device.runtime.runtimeId)],
    [
      "MQTT",
      str(device.runtime.mqtt) ??
        (device.runtime.mqtt === undefined
          ? undefined
          : json(device.runtime.mqtt)),
    ],
  ]);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  class="drawer"
  aria-labelledby="{prefix}-title"
  oncancel={onCancel}
  onpointerdown={onPointerDown}
  onclick={onClick}
>
  <div class="inner">
    <header class="head">
      <div class="title">
        <h1 id="{prefix}-title">{deviceName(device)}</h1>
        <span class="sub mono small">{id}</span>
      </div>
      <Badge tone={readiness.tone} label={readiness.label} />
      <button
        class="ghost icon-btn"
        disabled={!ready}
        title="프로젝트 상태 조회"
        onclick={() => send("project.getState")}
        ><RefreshCw size={14} aria-hidden="true" /> 상태 조회</button
      >
      <button class="ghost icon-only" onclick={close} aria-label="닫기"
        ><X size={16} aria-hidden="true" /></button
      >
    </header>

    {#if store.settings?.role === "viewer"}
      <p class="notice-line">조회 전용 모드입니다.</p>
    {:else if !ready}
      <p class="notice-line warn">
        이 기기는 지금 명령을 받을 수 없습니다 ({readiness.label}). 명령은 큐에
        쌓이지 않고 건너뜁니다.
      </p>
    {/if}
    {#if webView.outdated}
      <details class="notice-line warn">
        <summary
          >WebView {webView.version} · 구버전이라 화면이 다르게 보일 수 있습니다</summary
        >
        <p>{webView.fix}</p>
      </details>
    {/if}

    <div class="feedback" role="status">
      {#each store.toasts.slice(-1) as toast}<div
          class="notice tone-{toast.tone}"
        >
          {toast.text}
        </div>{/each}
    </div>
    <div
      class="tabs"
      role="tablist"
      aria-label="기기 상세"
      tabindex="-1"
      onkeydown={onTabKey}
    >
      {#each tabs as t (t.id)}
        <button
          id="{prefix}-tab-{t.id}"
          class="tab"
          role="tab"
          aria-selected={tab === t.id}
          aria-controls="{prefix}-panel-{t.id}"
          tabindex={tab === t.id ? 0 : -1}
          onclick={() => selectTab(t.id)}
          >{t.label}{#if t.id === "diag" && failures.length > 0}<span
              class="count bad"
              aria-label="실패 {failures.length}건">{failures.length}</span
            >{/if}</button
        >
      {/each}
    </div>

    <div class="body">
      <div
        id="{prefix}-panel-control"
        role="tabpanel"
        aria-labelledby="{prefix}-tab-control"
        hidden={tab !== "control"}
      >
        <details class="sec overview">
          <summary
            >기기 정보 · {device.readiness === "ready"
              ? currentSession || "세션 대기"
              : "마지막 수신 상태"} · 배터리 {percent(
              device.device.battery,
            )}</summary
          >
          <dl class="glance">
            <div>
              <dt>연결</dt>
              <dd>{readiness.label}</dd>
              <dd class="sub small">
                {device.serial ? "USB" : "브로커"} · 하트비트 {ago(device.lastHeartbeatAt, store.snapshot.now)}
              </dd>
            </div>
            <div>
              <dt>세션</dt>
              <dd class="mono" class:muted={!currentSession}>
                {currentSession ?? "없음"}
              </dd>
              <dd class="sub small">
                런타임 {str(device.runtime.status) ?? "—"}
              </dd>
            </div>
            <div>
              <dt>배터리</dt>
              <dd class="with-icon" class:tone-bad={batteryLow && !charging}>
                {#if charging}<BatteryCharging
                    size={14}
                    aria-hidden="true"
                  />{:else}<Battery size={14} aria-hidden="true" />{/if}
                {percent(device.device.battery)}
              </dd>
              <dd class="small" class:tone-ok={charging} class:sub={!charging}>
                {charging ? "충전 중" : batteryLow ? "충전 필요" : "충전 안 함"}
              </dd>
            </div>
            <div>
              <dt>화면</dt>
              <dd>{screenLabel}</dd>
              <dd class="sub small">
                밝기 {percent(device.device.brightness)} · 볼륨 {percent(
                  device.device.volume,
                )}
              </dd>
            </div>
            <div>
              <dt>프로젝트</dt>
              <dd class="mono">{str(device.runtime.projectId) ?? "—"}</dd>
              <dd class="sub small">
                {str(device.runtime.version) ?? "버전 없음"} · 호스트 {str(
                  device.device.hostVersion,
                ) ?? "—"}
              </dd>
            </div>
            <div>
              <dt>최근 명령</dt>
              {#if failures.length > 0}
                <dd class="tone-bad">실패 {failures.length}건</dd>
                <dd class="small tone-bad clip" title={failures[0].error}>
                  {failures[0].type}{failures[0].error
                    ? ` · ${failures[0].error}`
                    : ""}
                </dd>
              {:else}
                <dd>{history.length > 0 ? "정상" : "기록 없음"}</dd>
                <dd class="sub small">최근 {history.length}건</dd>
              {/if}
            </div>
          </dl>
        </details>

        <section class="sec">
          <h2>세션</h2>
          <div class="row">
            <input
              class="grow mono"
              aria-label="시작할 세션 ID"
              bind:value={nextSession}
            />
            <button
              class="small ghost"
              onclick={() =>
                (nextSession = sessionId(str(device.device.groupId) ?? id))}
              >새 ID</button
            >
            <button
              class="primary"
              disabled={!ready ||
                !nextSession.trim() ||
                !!currentSession ||
                device.runtime.status !== "mounted"}
              onclick={() => send("session.start", { sessionId: nextSession })}
              >세션 시작</button
            >
            <button
              disabled={!ready || !currentSession}
              onclick={() => send("session.end")}>세션 종료</button
            >
            <button
              class="danger"
              disabled={!ready}
              onclick={() =>
                confirmSend("프로젝트를 초기화할까요?", "project.reset")}
              >초기화</button
            >
          </div>
        </section>

        {#if flows.length > 0}
          <section class="sec">
            <h2>진행 상태</h2>
            <div class="stack">
              {#each flows as flow (flow.name)}
                <div class="flow" role="group" aria-label={flow.label}>
                  <b>{flow.label}</b>
                  <div class="row">
                    {#each flow.states as state (state.id)}
                      {@const current = state.id === flow.current}
                      <button
                        class="small"
                        class:primary={current}
                        aria-pressed={current}
                        disabled={!ready || state.disabled}
                        onclick={() =>
                          store.sendTo(
                            id,
                            "remix.flow.go",
                            { flow: flow.name, state: state.id },
                            "project",
                          )}>{state.label}</button
                      >
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          </section>
        {/if}

        <section class="sec">
          <h2>화면 · 소리</h2>
          <div class="row">
            <button
              disabled={!ready || device.runtime.status !== "mounted"}
              onclick={() => send("host.preview")}
              ><Eye size={14} aria-hidden="true" /> 화면 확인</button
            >
            <button disabled={!ready} onclick={() => send("device.screen.wake")}
              ><Sun size={14} aria-hidden="true" /> 화면 켜기</button
            >
            <button
              disabled={!ready}
              onclick={() => send("device.screen.sleep")}
              ><Moon size={14} aria-hidden="true" /> 화면 끄기</button
            >
            <button disabled={!ready} onclick={() => send("device.identify")}
              ><Crosshair size={14} aria-hidden="true" /> 기기 식별</button
            >
          </div>
          <div class="sliders">
            <label class="field"
              >밝기 <span class="mono">{percent(brightness)}</span><input
                type="range"
                min="0"
                max="1"
                step="0.05"
                bind:value={brightness}
              /></label
            >
            <button
              disabled={!ready}
              onclick={() =>
                send("device.screen.setBrightness", { brightness })}
              >밝기 적용</button
            >
            <label class="field"
              >볼륨 <span class="mono">{percent(volume)}</span><input
                type="range"
                min="0"
                max="1"
                step="0.05"
                bind:value={volume}
              /></label
            >
            <button
              disabled={!ready}
              onclick={() => send("device.audio.setVolume", { volume })}
              >볼륨 적용</button
            >
          </div>
          {#if isRecord(preview) && typeof preview.jpeg === "string"}
            <img
              class="preview"
              src={"data:image/jpeg;base64," + preview.jpeg}
              alt="최근 요청한 화면"
            />
          {/if}
        </section>

        <section class="sec">
          <div class="sec-head">
            <h2>관리자 PIN</h2>
            {#if adminPin === undefined}
              <Badge tone="muted" label="확인 불가" />
            {:else}
              <Badge
                tone={adminPin ? "ok" : "warn"}
                label={adminPin ? "설정됨" : "없음"}
              />
            {/if}
          </div>
          {#if adminPin === undefined}
            <p class="sub small">
              Host를 업데이트해야 PIN을 확인하고 설정할 수 있습니다.
            </p>
          {:else}
            <form class="row" onsubmit={setPin}>
              <input
                class="grow mono"
                aria-label="새 관리자 PIN"
                placeholder="새 PIN (숫자 4~12자리)"
                inputmode="numeric"
                autocomplete="off"
                maxlength="12"
                bind:value={newPin}
              />
              <button
                type="submit"
                disabled={!pinEditable || !/^[0-9]{4,12}$/.test(newPin)}
                >{adminPin ? "PIN 변경" : "PIN 설정"}</button
              >
              <button
                type="button"
                class="danger"
                disabled={!pinEditable || !adminPin}
                onclick={() =>
                  confirmSend(
                    "관리자 PIN을 해제할까요? 누구나 기기의 관리자 화면을 열 수 있게 됩니다.",
                    "device.adminPin.clear",
                  )}>해제</button
              >
            </form>
            {#if pinCommand?.error}
              <p class="err pin-error">{pinCommand.error}</p>
            {/if}
          {/if}
        </section>

        {#if projectState}
          {@const status = commandStatus(projectState.status)}
          <section class="sec">
            <h2>프로젝트 상태</h2>
            <p class="meta">
              {time(projectState.issuedAt)}
              <Badge tone={status.tone} label={status.label} />
            </p>
            {#if projectState.error}
              <p class="err">{projectState.error}</p>
            {/if}
            {#if projectState.result !== undefined}
              <pre>{json(projectState.result)}</pre>
            {/if}
          </section>
        {/if}
      </div>

      <div
        id="{prefix}-panel-project"
        role="tabpanel"
        aria-labelledby="{prefix}-tab-project"
        hidden={tab !== "project"}
      >
        <section class="sec">
          <h2>버전</h2>
          <div class="row">
            <span class="chip"
              >호스트 {str(device.device.hostVersion) ?? "—"}</span
            >
            <span class="chip" class:tone-warn={webView.outdated}
              >WebView {webView.version ?? "확인 불가"}</span
            >
            <span class="chip"
              >프로젝트 {str(device.runtime.projectId) ?? "—"}
              {str(device.runtime.version) ?? ""}</span
            >
            <span class="spacer"></span>
            <button
              class="danger"
              disabled={!ready || store.settings?.role !== "admin"}
              onclick={() =>
                confirmSend("이전 버전으로 롤백할까요?", "project.rollback")}
              >롤백</button
            >
          </div>
        </section>

        <section class="sec">
          <div class="sec-head">
            <h2>프로젝트 상수</h2>
            <button
              disabled={!ready}
              onclick={() => send("project.constants.get")}>조회</button
            >
          </div>
          {#if constants}
            {@const status = commandStatus(constants.status)}
            <p class="meta">
              {time(constants.issuedAt)}
              <Badge tone={status.tone} label={status.label} />
              {#if constantsResult}· 리비전 <b class="mono"
                  >{json(constantsResult.revision)}</b
                >{/if}
            </p>
            {#if constantsResult}
              {#if requiresRefresh && save}
                <p class="notice-line">
                  {commandStatus(save.status).label} · 설정 변경 후 다시 조회하세요.
                </p>
              {:else if save && save.issuedAt >= constants.issuedAt && save.error}
                <p class="err">{save.error}</p>
              {/if}
              {#key constants.id}
                <ConstantsEditor
                  config={constantsResult}
                  deviceId={id}
                  enabled={ready &&
                    !requiresRefresh &&
                    store.settings?.role === "admin" &&
                    device.runtime.projectId === constantsResult.projectId}
                  apply={applyConstants}
                />
              {/key}
              <details>
                <summary class="sub small">조회 결과 전체</summary>
                <pre>{json(constantsResult)}</pre>
              </details>
            {:else if constants.error}
              <p class="err">{constants.error}</p>
            {/if}
          {:else}
            <p class="sub small">
              조회 후 오버라이드를 편집하고 적용할 수 있습니다.
            </p>
          {/if}
        </section>

        <section class="sec">
          <div class="sec-head">
            <h2>프로젝트 명령</h2>
            <span class="sub small">{device.capabilities.length}개 게시됨</span>
          </div>
          {#if device.capabilities.length === 0}
            <p class="sub small">기기가 게시한 명령이 없습니다.</p>
          {:else}
            <div class="stack">
              <select
                bind:value={selectedCapability}
                aria-label="프로젝트 명령 선택"
              >
                <option value="">명령 선택</option>
                {#each device.capabilities as spec (spec.type)}<option
                    value={spec.type}
                    >{spec.label ?? spec.type} ({spec.type})</option
                  >{/each}
              </select>
              {#if capability}
                {#key capability.type}
                  <CommandForm
                    spec={capability}
                    disabled={!ready}
                    onsubmit={(args) =>
                      store.sendTo(
                        id,
                        capability.type,
                        args,
                        channelOf(capability),
                      )}
                  />
                {/key}
              {/if}
            </div>
          {/if}
        </section>
      </div>

      <div
        id="{prefix}-panel-diag"
        role="tabpanel"
        aria-labelledby="{prefix}-tab-diag"
        hidden={tab !== "diag"}
      >
        <section class="sec">
          <div class="sec-head">
            <h2>최근 명령</h2>
            {#if failures.length > 0}<span class="small tone-bad"
                >실패 {failures.length}건</span
              >{/if}
          </div>
          {#if history.length === 0}<p class="sub small">
              기록이 없습니다.
            </p>{:else}
            <table class="history">
              <thead>
                <tr><th>시각</th><th>명령</th><th>상태</th><th>오류</th></tr>
              </thead>
              <tbody>
                {#each history as record (record.id)}
                  {@const status = commandStatus(record.status)}
                  <tr class:failed={isFailure(record)}
                    ><td class="mono small">{time(record.issuedAt)}</td><td
                      class="mono small">{record.type}</td
                    ><td><Badge tone={status.tone} label={status.label} /></td
                    ><td class="small err-cell">{record.error ?? ""}</td></tr
                  >
                {/each}
              </tbody>
            </table>
          {/if}
        </section>

        <section class="sec">
          <div class="sec-head">
            <h2>진단</h2>
            <div class="row">
              <button disabled={!ready} onclick={() => send("host.diagnostics")}
                >진단 정보</button
              >
              <button disabled={!ready} onclick={() => send("host.getLogs")}
                >호스트 로그</button
              >
            </div>
          </div>
          {#each diagnosticRecords as { label, record } (label)}
            {#if record}
              {@const status = commandStatus(record.status)}
              <p class="meta">
                {label} · {time(record.issuedAt)}
                <Badge tone={status.tone} label={status.label} />
              </p>
              {#if record.error}<p class="err">{record.error}</p>{/if}
              {#if record.result !== undefined}<pre>{json(
                    record.result,
                  )}</pre>{/if}
            {/if}
          {/each}
        </section>

        <section class="sec">
          <h2>로그 · 이벤트</h2>
          {#if logs.length === 0}<p class="sub small">
              수신된 로그가 없습니다.
            </p>{:else}
            <div class="logs mono">
              {#each logs as entry (entry.seq)}
                <div
                  class:tone-bad={entry.level === "error"}
                  class:tone-warn={entry.level === "warn"}
                >
                  <span class="sub">{time(entry.at)}</span>
                  <span class:tone-info={entry.kind === "event"}
                    >{entry.kind === "event"
                      ? "EVT"
                      : (entry.level ?? "LOG").toUpperCase()}</span
                  >
                  {entry.message}
                </div>
              {/each}
            </div>
          {/if}
        </section>

        <section class="sec">
          <h2>기기 · 런타임 정보</h2>
          <div class="two">
            <dl class="kv">
              {#each deviceFields as [k, v] (k)}<dt>{k}</dt>
                <dd>{v ?? "—"}</dd>{/each}
            </dl>
            <dl class="kv">
              {#each runtimeFields as [k, v] (k)}<dt>{k}</dt>
                <dd>{v ?? "—"}</dd>{/each}
            </dl>
          </div>
        </section>

        <section class="sec">
          <details>
            <summary>원본 상태 데이터</summary>
            <div class="stack raw">
              <h3>state/device</h3>
              <pre>{json(device.device)}</pre>
              <h3>state/runtime</h3>
              <pre>{json(device.runtime)}</pre>
              <h3>state/project</h3>
              <pre>{json(device.project)}</pre>
              <h3>capabilities</h3>
              <pre>{json(device.capabilities)}</pre>
            </div>
          </details>
        </section>
      </div>
    </div>
  </div>
</dialog>

<style>
  .flow {
    display: grid;
    gap: 6px;
  }
  .flow button[aria-pressed="true"]:disabled {
    opacity: 1;
  }
  .feedback {
    position: absolute;
    bottom: 16px;
    right: 24px;
    max-width: 80%;
    pointer-events: none;
    z-index: 3;
  }
  .drawer {
    --d-bg: var(--bg);
    --d-text: var(--text);
    --d-lemon: var(--accent);
    position: fixed;
    inset: var(--titlebar) 0 0 auto;
    margin: 0;
    width: min(760px, 92vw);
    max-width: none;
    height: calc(100dvh - var(--titlebar));
    max-height: none;
    padding: 0;
    border: 0;
    border-left: 1px solid var(--line);
    background: var(--d-bg);
    color: var(--d-text);
    box-shadow: none;
  }
  .drawer::backdrop {
    background: rgb(10 9 8 / 0.6);
  }
  .inner {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 18px 24px 14px;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--sub);
  }
  .sec-head h2 {
    margin: 0;
  }
  .icon-btn,
  .icon-only,
  .sec button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .icon-only {
    padding: 6px;
  }
  .notice-line {
    margin: 0;
    padding: 8px 24px;
    border-top: 1px solid var(--line);
    color: var(--sub);
    font-size: 13px;
  }
  .notice-line.warn {
    color: var(--warn);
  }
  .notice-line p {
    margin: 6px 0 2px;
    color: var(--d-text);
  }
  .tabs {
    display: flex;
    gap: 4px;
    padding: 0 24px;
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  .tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    margin-bottom: -1px;
    padding: 10px 12px;
    color: var(--sub);
    font-weight: 500;
    cursor: pointer;
  }
  .tab:hover {
    color: var(--d-text);
  }
  .tab[aria-selected="true"] {
    color: var(--d-lemon);
    border-bottom-color: var(--d-lemon);
  }
  .tab:focus-visible {
    outline: 1px solid var(--d-lemon);
    outline-offset: -3px;
  }
  .count {
    font-size: 11px;
    line-height: 1;
    padding: 2px 5px;
    border: 1px solid currentColor;
    border-radius: 8px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0 24px 24px;
  }
  .sec {
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
  }
  .sec:last-child {
    border-bottom: 0;
  }
  .sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }
  .overview summary {
    color: var(--sub);
    overflow-wrap: anywhere;
  }
  .overview[open] summary {
    margin-bottom: 12px;
  }
  .glance {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-top: 1px solid var(--line);
  }
  .glance > div {
    padding: 10px 12px 10px 0;
    border-bottom: 1px solid var(--line);
    min-width: 0;
  }
  .glance > div:not(:nth-child(3n + 1)) {
    padding-left: 12px;
    border-left: 1px solid var(--line);
  }
  .glance dt {
    font-size: 11px;
    color: var(--sub);
    margin-bottom: 4px;
  }
  .glance dd {
    margin: 0;
    font-size: 15px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .glance dd.small {
    font-size: 12px;
    margin-top: 2px;
  }
  .with-icon {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .muted {
    color: var(--sub);
  }
  .clip {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pin-error {
    margin: 10px 0 0;
  }
  .sliders {
    display: grid;
    grid-template-columns: 1fr auto 1fr auto;
    gap: 10px;
    align-items: end;
    margin-top: 12px;
  }
  .preview {
    display: block;
    max-width: 100%;
    max-height: 390px;
    margin: 14px auto 0;
    border: 1px solid var(--line);
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    font-size: 12px;
    color: var(--sub);
  }
  .err {
    margin: 0 0 8px;
    padding-left: 10px;
    border-left: 2px solid var(--bad);
    color: var(--bad);
    font-size: 13px;
  }
  pre {
    margin: 0 0 8px;
    max-height: 280px;
    overflow: auto;
    background: transparent;
    border: 0;
    border-left: 1px solid var(--line);
    border-radius: 0;
    padding: 4px 0 4px 10px;
  }
  .history {
    width: 100%;
    border-collapse: collapse;
  }
  .history th {
    text-align: left;
    font-size: 11px;
    font-weight: 500;
    color: var(--sub);
    padding: 4px 8px 4px 0;
    border-bottom: 1px solid var(--line);
  }
  .history td {
    padding: 6px 8px 6px 0;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
  }
  .history tr.failed .err-cell {
    color: var(--bad);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .grow {
    flex: 1;
  }
  .logs {
    max-height: 320px;
    overflow: auto;
    display: grid;
    gap: 2px;
    font-size: 12px;
  }
  .raw {
    margin-top: 10px;
  }
  summary {
    cursor: pointer;
  }
  .tone-bad {
    color: var(--bad);
  }
  .tone-warn {
    color: var(--warn);
  }
  .tone-ok {
    color: var(--ok);
  }
  @media (max-width: 640px) {
    .glance {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .glance > div:not(:nth-child(3n + 1)) {
      padding-left: 0;
      border-left: 0;
    }
    .sliders,
    .two {
      grid-template-columns: 1fr;
    }
  }
</style>
