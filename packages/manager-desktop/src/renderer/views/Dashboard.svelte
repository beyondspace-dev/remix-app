<script lang="ts">
  import Search from "@lucide/svelte/icons/search";
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import Tablet from "@lucide/svelte/icons/tablet";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Zap from "@lucide/svelte/icons/zap";
  import Crosshair from "@lucide/svelte/icons/crosshair";
  import Sun from "@lucide/svelte/icons/sun";
  import Moon from "@lucide/svelte/icons/moon";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import Radio from "@lucide/svelte/icons/radio";
  import ArrowUp from "@lucide/svelte/icons/arrow-up";
  import ArrowDown from "@lucide/svelte/icons/arrow-down";
  import { store, deviceName } from "../lib/store.svelte";
  import { READINESS, ago, str, num, percent } from "../lib/format";
  import type { DeviceView } from "../../shared/protocol";
  let query = $state(""),
    group = $state(""),
    filter = $state("all"),
    descending = $state(false);
  const devices = $derived(store.snapshot.devices);
  function issue(d: DeviceView) {
    if (d.readiness !== "ready") return READINESS[d.readiness].label;
    if (d.runtime.status === "needsConfiguration") return "설정 필요";
    if (d.runtime.status !== "mounted") return "실행 확인";
    if (d.runtime.webview === "stale") return "응답 지연";
    if (
      Array.isArray(d.runtime.mqtt) &&
      d.runtime.mqtt.some((x) => x?.ready === false)
    )
      return "MQTT 점검";
    if ((num(d.device.battery) ?? 1) < 0.2 && !d.device.charging)
      return "충전 필요";
    return "";
  }
  const base = $derived(
    devices.filter(
      (d) =>
        (!group || d.device.groupId === group) &&
        [deviceName(d), d.deviceId, d.device.groupId, d.runtime.projectId].some(
          (x) =>
            String(x ?? "")
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        ),
    ),
  );
  const filters = $derived([
    { id: "all", label: "전체", rows: base },
    {
      id: "active",
      label: "세션 진행 중",
      rows: base.filter(
        (d) => d.readiness === "ready" && d.runtime.sessionState === "running",
      ),
    },
    {
      id: "warn",
      label: "점검 필요",
      rows: base.filter((d) => d.readiness !== "offline" && issue(d)),
    },
    {
      id: "offline",
      label: "오프라인",
      rows: base.filter((d) => d.readiness === "offline"),
    },
  ]);
  const visible = $derived(
    [...(filters.find((f) => f.id === filter)?.rows ?? [])].sort(
      (a, b) =>
        deviceName(a).localeCompare(deviceName(b), "ko", { numeric: true }) *
        (descending ? -1 : 1),
    ),
  );
  let search: HTMLInputElement;
  function shortcut(e: KeyboardEvent) {
    if (e.ctrlKey && e.key === "f" && !store.selected) {
      e.preventDefault();
      search.focus();
      search.select();
    }
  }
</script>

<svelte:window onkeydown={shortcut} />
<div class="stack">
  <header class="row">
    <h1>기기 현황</h1>
    <span class="spacer"></span>
    <label class="search"
      ><Search size={16} /><input
        type="search"
        bind:this={search}
        bind:value={query}
        aria-label="기기 검색"
        placeholder="기기 이름, ID, 프로젝트 검색"
        title="Ctrl + F"
      /></label
    >
    <select aria-label="그룹 필터" bind:value={group}
      ><option value="">모든 그룹</option
      >{#each store.groups.filter((g) => g.assigned) as g}<option
          value={g.groupId}>{g.groupId}</option
        >{/each}</select
    >
  </header>
  {#if devices.length}
    <div class="tabs">
      {#each filters as item}<button
          aria-pressed={filter === item.id}
          onclick={() => (filter = item.id)}
          >{item.label}<span>{item.rows.length}</span></button
        >{/each}
    </div>
    <div class="list">
      <table>
        <thead
          ><tr>
            <th aria-sort={descending ? "descending" : "ascending"}
              ><button class="sort" onclick={() => (descending = !descending)}
                >기기 {#if descending}<ArrowDown size={14} />{:else}<ArrowUp
                    size={14}
                  />{/if}</button
              ></th
            >
            <th>상태</th><th>그룹</th><th>프로젝트</th><th>배터리</th><th
              >화면</th
            ><th>마지막 수신</th><th>빠른 제어</th><th aria-label="상세"></th>
          </tr></thead
        >
        <tbody>
          {#each visible as d (d.deviceId)}
            {@const off = d.readiness === "offline"}
            {@const problem = issue(d)}
            {@const on = d.device.interactive}
            {@const level = num(d.device.battery)}
            {@const disabled =
              store.settings?.role === "viewer" || d.readiness !== "ready"}
            <tr class:off>
              <td
                ><button
                  class="identity"
                  onclick={() => store.open(d.deviceId)}
                >
                  {#if /tab|pad/i.test(String(d.device.model))}<Tablet
                      size={22}
                    />{:else}<Smartphone size={22} />{/if}
                  <span
                    ><strong>{deviceName(d)}</strong><small>{d.deviceId}</small
                    ></span
                  ></button
                ></td
              >
              <td
                ><span
                  class="row state"
                  class:tone-warn={!!problem && !off}
                  class:tone-muted={off}
                >
                  {#if problem && !off}<TriangleAlert size={14} />{:else}<i
                      class:offline={off}
                    ></i>{/if}
                  {problem || "온라인"}</span
                ></td
              >
              <td>{str(d.device.groupId) ?? "미지정"}</td>
              <td
                ><strong>{str(d.runtime.projectId) ?? "—"}</strong><small
                  >{off
                    ? "연결 끊김"
                    : d.runtime.sessionState === "running"
                      ? (str(d.runtime.sessionId) ?? "진행 중")
                      : d.runtime.status === "mounted"
                        ? "세션 대기"
                        : problem}</small
                ></td
              >
              <td
                ><span
                  class="row power"
                  class:tone-warn={problem === "충전 필요"}
                  >{#if level !== undefined}<span class="cell"
                      ><span style:width={percent(level)}></span></span
                    >{/if}{percent(level)}{#if d.device.charging}<Zap
                      size={13}
                      aria-label="충전 중"
                    />{/if}</span
                ></td
              >
              <td>{on === true ? "켜짐" : on === false ? "꺼짐" : "—"}</td>
              <td class="sub">{ago(d.lastSeenAt, store.snapshot.now)}</td>
              <td
                ><div class="actions">
                  <button
                    class="ghost"
                    aria-label={deviceName(d) + " 식별"}
                    title="기기 식별"
                    {disabled}
                    onclick={() => store.sendTo(d.deviceId, "device.identify")}
                    ><Crosshair size={17} /></button
                  >
                  <button
                    class="ghost"
                    aria-label={deviceName(d) +
                      (on ? " 화면 끄기" : " 화면 켜기")}
                    title={on ? "화면 끄기" : "화면 켜기"}
                    {disabled}
                    onclick={() =>
                      store.sendTo(
                        d.deviceId,
                        on ? "device.screen.sleep" : "device.screen.wake",
                      )}
                    >{#if on}<Moon size={17} />{:else}<Sun
                        size={17}
                      />{/if}</button
                  >
                </div></td
              >
              <td
                ><button
                  class="ghost"
                  aria-label={deviceName(d) + " 상세"}
                  onclick={() => store.open(d.deviceId)}
                  ><ChevronRight size={17} /></button
                ></td
              >
            </tr>
          {:else}<tr
              ><td colspan="9" class="empty"
                >조건에 맞는 기기가 없습니다. <button
                  onclick={() => {
                    filter = "all";
                    group = "";
                    query = "";
                  }}>필터 초기화</button
                ></td
              ></tr
            >{/each}
        </tbody>
      </table>
    </div>
  {:else}
    <div class="empty">
      <Radio size={34} />
      <h2>
        {store.connected
          ? "등록한 기기의 신호를 기다리고 있습니다"
          : "브로커에 연결해 주세요"}
      </h2>
      {#if store.settings?.role === "admin"}<p>
          {store.connected
            ? "새 기기를 USB로 연결한 뒤 ADB에서 등록하세요."
            : "설정에서 MQTT 브로커 주소와 사이트 ID를 확인하세요."}
        </p>
        <button
          class="primary"
          onclick={() => (store.view = store.connected ? "adb" : "settings")}
          >{store.connected ? "기기 등록" : "설정 열기"}</button
        >{/if}
    </div>
  {/if}
</div>

<style>
  .search {
    width: clamp(215px, 21vw, 320px);
  }
  select {
    width: 150px;
  }
  .tabs,
  .actions {
    display: flex;
  }
  .tabs {
    gap: 26px;
    border-bottom: 1px solid var(--rule);
  }
  .tabs button,
  .identity,
  .sort {
    border: 0;
    padding: 0;
    border-radius: 0;
    background: none;
  }
  .tabs button {
    height: 44px;
    color: var(--sub);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }
  .tabs button[aria-pressed="true"] {
    color: var(--accent);
    border-color: currentColor;
  }
  .tabs span {
    font-variant-numeric: tabular-nums;
  }
  .list {
    margin-top: -16px;
    overflow: auto;
  }
  th {
    border-top: 0;
    white-space: nowrap;
  }
  th:nth-child(8) {
    text-align: center;
  }
  .sort {
    min-height: 0;
  }
  td {
    padding-block: 13px;
  }
  td:last-child {
    width: 42px;
    padding-inline: 0;
  }
  tr:hover td,
  tr:focus-within td {
    background: var(--panel);
  }
  .identity {
    text-align: left;
    gap: 13px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .identity:hover,
  .sort:hover,
  .tabs button:hover {
    color: var(--accent);
  }
  .identity strong {
    font-size: 15px;
  }
  strong {
    font-weight: 580;
  }
  small {
    display: block;
    color: var(--sub);
    margin-top: 3px;
    font-size: 12px;
  }
  .state,
  .power {
    gap: 7px;
    flex-wrap: nowrap;
    white-space: nowrap;
    font-size: 13px;
  }
  i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ok);
  }
  i.offline {
    background: none;
    border: 1px solid currentColor;
  }
  .cell {
    display: flex;
    width: 23px;
    height: 12px;
    padding: 2px;
    border: 1px solid currentColor;
    border-radius: 3px;
    position: relative;
  }
  .cell:after {
    content: "";
    background: currentColor;
    position: absolute;
    inset: 3px -3px 3px auto;
    width: 1px;
  }
  .cell span {
    background: currentColor;
  }
  .ghost {
    color: var(--sub);
    width: 34px;
    padding: 0;
  }
  .actions {
    justify-content: center;
  }
  .off {
    color: var(--sub);
  }
  .empty h2 {
    color: var(--text);
    margin: 16px 0 6px;
  }
  .empty p {
    margin-bottom: 22px;
  }
  @media (max-width: 1200px) {
    td,
    th {
      padding-inline: 6px;
    }
    .identity {
      gap: 6px;
    }
    .identity :global(svg) {
      display: none;
    }
  }
</style>
