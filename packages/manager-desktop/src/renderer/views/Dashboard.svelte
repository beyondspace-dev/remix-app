<script lang="ts">
  import ThemePicker from "../components/ThemePicker.svelte";
  import Search from "@lucide/svelte/icons/search";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Zap from "@lucide/svelte/icons/zap";
  import Crosshair from "@lucide/svelte/icons/crosshair";
  import Sun from "@lucide/svelte/icons/sun";
  import Moon from "@lucide/svelte/icons/moon";
  import WifiOff from "@lucide/svelte/icons/wifi-off";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import { HOST_COMMANDS } from "../../shared/protocol";
  import { commandStatus, time } from "../lib/format";
  import Radio from "@lucide/svelte/icons/radio";
  import ArrowUp from "@lucide/svelte/icons/arrow-up";
  import ArrowDown from "@lucide/svelte/icons/arrow-down";
  import { store, deviceName } from "../lib/store.svelte";
  import { READINESS, ago, str, num, percent, webViewOf } from "../lib/format";
  import type { DeviceView } from "../../shared/protocol";
  let query = $state(""),
    filter = $state("all"),
    descending = $state(false);
  const devices = $derived(store.snapshot.devices);
  function issue(d: DeviceView) {
    if (d.readiness !== "ready") return READINESS[d.readiness].label;
    if (d.runtime.status === "needsConfiguration") return "설정 필요";
    if (d.runtime.status === "empty") return "프로젝트 없음";
    if (d.runtime.status !== "mounted") return "실행 확인";
    if (d.runtime.webview === "stale") return "응답 지연";
    if (
      Array.isArray(d.runtime.mqtt) &&
      d.runtime.mqtt.some((x) => x?.ready === false)
    )
      return "MQTT 점검";
    if ((num(d.device.battery) ?? 1) < 0.2 && !d.device.charging)
      return "충전 필요";
    if (webViewOf(d).outdated) return "WebView 구버전";
    return "";
  }
  const base = $derived(
    devices.filter(
      (d) =>
        (!store.focus || store.themeName(d) === store.focus) &&
        [
          store.themeName(d),
          deviceName(d),
          d.deviceId,
          d.device.groupId,
          d.runtime.projectId,
        ].some((x) =>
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
  const sections = $derived.by(() => {
    const rows = new Map<string, DeviceView[]>();
    for (const d of visible) {
      const id = store.themeName(d);
      if (!rows.has(id)) rows.set(id, []);
      rows.get(id)!.push(d);
    }
    return store.groups
      .filter((g) => rows.has(g.groupId))
      .map((g) => ({ id: g.groupId, items: rows.get(g.groupId)! }));
  });
  function toggle(id: string) {
    const folded = store.themes.folded;
    store.saveThemes({
      folded: folded.includes(id)
        ? folded.filter((x) => x !== id)
        : [...folded, id],
    });
  }
  let search = $state<HTMLInputElement>();
  let tools = $state(false);
  const active = $derived(Boolean(query || filter !== "all" || descending));
  const recent = $derived(
    store.snapshot.history
      .filter((item) => visible.some((d) => d.deviceId === item.deviceId))
      .slice(0, visible.length === 1 ? 3 : 2),
  );
  function filterReset() {
    query = "";
    filter = "all";
    descending = false;
  }
  function shortcut(e: KeyboardEvent) {
    if (
      !document.querySelector("dialog[open]") &&
      e.ctrlKey &&
      e.key === "f" &&
      !store.selected &&
      devices.length
    ) {
      e.preventDefault();
      tools = true;
      requestAnimationFrame(() => {
        search?.focus();
        search?.select();
      });
    }
  }
</script>

<svelte:window onkeydown={shortcut} />
<div class="stack">
  <header class="row">
    <h1>기기 현황</h1>
    <span class="spacer"></span>
    {#if devices.length}
      <ThemePicker />
      <button
        class:marked={active}
        aria-expanded={tools}
        onclick={() => (tools = !tools)}
        ><SlidersHorizontal size={16} />{active
          ? "필터 적용 중"
          : "검색·필터"}</button
      >
    {/if}
  </header>
  {#if tools && devices.length}
    <div class="tools">
      <div class="row">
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
        <button
          aria-label="기기 이름 정렬"
          onclick={() => (descending = !descending)}
          >이름 {#if descending}<ArrowDown size={15} />{:else}<ArrowUp
              size={15}
            />{/if}</button
        >
        {#if active}<button onclick={filterReset}>필터 초기화</button>{/if}
      </div>
      <div class="tabs">
        {#each filters as item}<button
            aria-pressed={filter === item.id}
            onclick={() => (filter = item.id)}
            >{item.label}<span>{item.rows.length}</span></button
          >{/each}
      </div>
    </div>
  {/if}
  {#if devices.length}
    {#each sections as section (section.id)}
      {@const closed =
        sections.length > 1 &&
        !query &&
        filter === "all" &&
        store.themes.folded.includes(section.id)}
      {@const problems = section.items.filter((d) => issue(d)).length}
      <div class="theme">
        <div class="row heading">
          {#if sections.length > 1 && !query && filter === "all"}
            <button
              class="ghost fold"
              aria-expanded={!closed}
              onclick={() => toggle(section.id)}
              ><ChevronRight size={16} />{section.id}</button
            >
          {:else}<h2>{section.id}</h2>{/if}
          <span class="sub">{section.items.length}대</span>
          {#if problems}<span class="tone-warn small">점검 {problems}대</span
            >{/if}
          <span class="spacer"></span>
          <button
            class="ghost small sub"
            onclick={() => {
              if (store.saveThemes({ focus: section.id }))
                store.view = "groups";
            }}
            >세션 관리{#if query || filter !== "all"}
              (테마 전체){/if}<ChevronRight size={14} /></button
          >
        </div>
        {#if !closed}
          <div
            class="deck"
            class:single={visible.length === 1}
            class:compact={visible.length >= 7 ||
              (sections.length > 1 && section.items.length === 1)}
          >
            {#each section.items as d (d.deviceId)}
              {@const off = d.readiness !== "ready"}
              {@const problem = issue(d)}
              {@const on = d.device.interactive}
              {@const level = num(d.device.battery)}
              {@const disabled =
                (store.settings?.role !== "admin" &&
                  store.settings?.role !== "operator") ||
                off}
              {@const running = d.runtime.sessionState === "running"}
              {@const project = str(d.runtime.projectId)}
              <article class:off>
                <header>
                  <div class="meta">
                    <span
                      class:tone-warn={!!problem && !off}
                      class:tone-muted={off}
                      class:tone-ok={!problem}
                    >
                      {#if problem}<TriangleAlert size={14} />{:else}<i
                        ></i>{/if}
                      {problem || "온라인"}
                    </span>
                    <span>{ago(d.lastSeenAt, store.snapshot.now)}</span>
                  </div>
                  <button
                    class="identity"
                    onclick={() => store.open(d.deviceId)}
                    >{deviceName(d)}</button
                  >
                  <div class="sub small">
                    {d.deviceId}{d.serial ? " · USB" : ""}
                  </div>
                </header>
                <div
                  class="phone"
                  class:lit={!off && on === true}
                  class:tablet={/tab|pad/i.test(String(d.device.model))}
                  aria-hidden="true"
                >
                  <span></span>
                  {#if off}<WifiOff size={20} />{:else if on === true}<Sun
                      size={22}
                    />{:else if on === false}<Moon size={22} />{:else}—{/if}
                  <b></b>
                </div>
                <section>
                  <div class="session">
                    {off
                      ? "상태 확인 불가"
                      : d.runtime.status !== "mounted"
                        ? "세션 시작 불가"
                        : running
                          ? "세션 진행 중"
                          : "세션 대기"}
                  </div>
                  {#if !off && project && !/^[0-9a-f-]{36}$/i.test(project)}<span
                      class="sub">{project}</span
                    >{/if}
                  {#if !off && running && str(d.runtime.sessionId)}<span
                      class="mono sub">{str(d.runtime.sessionId)}</span
                    >{/if}
                </section>
                <div class="power">
                  <span
                    >화면 {off
                      ? "—"
                      : on === true
                        ? "켜짐"
                        : on === false
                          ? "꺼짐"
                          : "—"}</span
                  >
                  <span class:tone-warn={problem === "충전 필요"}>
                    {#if !off && level !== undefined}<span class="cell"
                        ><span style:width={percent(level)}></span></span
                      >{/if}
                    {off ? "—" : percent(level)}
                    {#if !off && d.device.charging}<Zap
                        size={14}
                        aria-label="충전 중"
                      />{/if}
                  </span>
                </div>
                <footer>
                  <button
                    aria-label={deviceName(d) + " 식별"}
                    title="기기 식별"
                    {disabled}
                    onclick={() => store.sendTo(d.deviceId, "device.identify")}
                    ><Crosshair size={16} /><span>식별</span></button
                  >
                  <button
                    aria-label={deviceName(d) +
                      (on ? " 화면 끄기" : " 화면 켜기")}
                    title={on ? "화면 끄기" : "화면 켜기"}
                    {disabled}
                    onclick={() =>
                      store.sendTo(
                        d.deviceId,
                        on ? "device.screen.sleep" : "device.screen.wake",
                      )}
                  >
                    {#if on}<Moon size={16} />{:else}<Sun size={16} />{/if}<span
                      >{on ? "화면 끄기" : "화면 켜기"}</span
                    >
                  </button>
                  <button
                    class="detail"
                    aria-label={deviceName(d) + " 상세"}
                    onclick={() => store.open(d.deviceId)}
                    >상세<ChevronRight size={15} /></button
                  >
                </footer>
              </article>
            {/each}
          </div>
        {/if}
      </div>
    {:else}
      <div class="empty">
        조건에 맞는 기기가 없습니다. <button onclick={filterReset}
          >필터 초기화</button
        >
      </div>
    {/each}
    {#if recent.length}
      <section class="recent">
        <header class="row">
          <h2>최근 명령</h2>
          <span class="spacer"></span><button
            class="ghost small sub"
            onclick={() => (store.view = "reports")}
            >전체 기록<ChevronRight size={14} /></button
          >
        </header>
        {#each recent as item}
          {@const device = visible.find((d) => d.deviceId === item.deviceId)}
          {@const status = commandStatus(item.status)}
          <div class="record">
            <time>{time(item.issuedAt)}</time>
            <span
              >{(item.channel === "project"
                ? device?.capabilities
                : HOST_COMMANDS
              )?.find((c) => c.type === item.type)?.label ?? item.type}</span
            >
            {#if visible.length > 1 && device}<span class="sub"
                >{deviceName(device)}</span
              >{/if}
            <span class="tone-{status.tone}">{status.label}</span>
          </div>
        {/each}
      </section>
    {/if}
  {:else}
    <div class="empty">
      <Radio size={34} />
      <h2>
        {store.connected
          ? "등록한 기기의 신호를 기다리고 있습니다"
          : "연결된 기기가 없습니다"}
      </h2>
      {#if store.settings?.role === "admin"}<p>
          {store.connected
            ? "ADB · 배포에서 QR로 설치하거나 USB로 기기를 등록하세요."
            : "Host를 설치한 기기를 USB로 연결하면 바로 제어할 수 있습니다. 무선으로 제어하려면 설정에서 MQTT 브로커에 연결하세요."}
        </p>
        <button
          class="primary"
          onclick={() => (store.view = store.connected ? "adb" : "settings")}
          >{store.connected ? "기기 등록" : "설정 열기"}</button
        >{/if}
      {#if store.settings?.role === "admin" && !store.connected}
        <button onclick={() => (store.view = "adb")}>기기 설치</button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .stack {
    max-width: 1180px;
    margin-inline: auto;
    container: board / inline-size;
  }
  .tools {
    display: grid;
    gap: 12px;
  }
  .search {
    flex: 1;
    min-width: 160px;
  }
  .heading {
    margin-bottom: 8px;
    overflow-wrap: anywhere;
  }
  .fold {
    font-size: 16px;
    font-weight: 650;
    padding: 0;
    overflow-wrap: anywhere;
    white-space: normal;
  }
  .fold[aria-expanded="true"] :global(svg) {
    transform: rotate(90deg);
  }
  .compact.deck {
    grid-template-columns: 1fr;
    gap: 6px;
  }
  .compact article {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 10px 14px;
    border-radius: 8px;
  }
  .compact article section {
    flex: 0 1 156px;
    min-width: 0;
  }
  .compact .power {
    flex: 0 0 140px;
  }
  .compact article header {
    flex: 1;
  }
  .compact .phone,
  .compact .meta span + span {
    display: none;
  }
  .compact .identity {
    font-size: 16px;
    margin: 0;
  }
  .compact footer {
    margin: 0;
    border: 0;
    padding: 0;
  }
  .compact article section {
    max-width: 28%;
    padding: 0;
    margin: 0;
  }
  .compact .power {
    margin: 0;
  }
  @container board (width<720px) {
    .compact .power {
      flex-direction: column;
      flex-basis: auto;
    }
    .compact article section {
      display: none;
    }
  }

  .tabs {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }
  .tabs button {
    border: 0;
    padding: 4px;
    background: none;
    color: var(--sub);
  }
  .tabs button[aria-pressed="true"],
  .marked {
    color: var(--accent);
  }
  .tabs span {
    font-variant-numeric: tabular-nums;
  }
  .deck {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 238px), 1fr));
    gap: 14px;
  }
  article {
    display: grid;
    min-width: 0;
    background: var(--device-surface);
    border: 1px solid var(--line);
    border-radius: 12px;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto 1fr auto auto;
    gap: 20px 10px;
    padding: 20px;
    overflow-wrap: anywhere;
  }
  article header {
    grid-column: 1/-1;
    min-width: 0;
  }
  .meta,
  .meta span,
  .power,
  .power > span,
  footer {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .meta,
  .power {
    font-size: 13px;
    color: var(--sub);
    justify-content: space-between;
  }
  .meta i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: currentColor;
  }
  .identity {
    display: block;
    white-space: normal;
    text-align: left;
    overflow-wrap: anywhere;
    letter-spacing: -0.035em;
    font-size: 21px;
    line-height: 1.26;
    font-weight: 660;
    border: 0;
    background: none;
    padding: 0;
    margin: 12px 0 1px;
  }
  .identity:hover {
    text-decoration: underline;
    text-underline-offset: 5px;
  }
  article section {
    grid-column: 1;
    grid-row: 2;
    align-self: center;
    display: grid;
    gap: 3px;
    min-width: 0;
  }
  .session {
    font-weight: 610;
    font-size: 16px;
  }
  .phone {
    justify-self: end;
    align-self: center;
    grid-column: 2;
    grid-row: 2;
    position: relative;
    display: grid;
    place-items: center;
    width: 44px;
    aspect-ratio: 0.53;
    border-radius: 9px;
    border: 2px solid #87817b;
    color: var(--sub);
    background: var(--bg);
  }
  .phone.tablet {
    aspect-ratio: 0.74;
    width: 58px;
  }
  .phone span,
  .phone b {
    position: absolute;
    background: currentColor;
  }
  .phone span {
    top: 6%;
    width: 4px;
    height: 4px;
    border-radius: 50%;
  }
  .phone b {
    bottom: 5%;
    height: 2px;
    width: 29%;
    border-radius: 2px;
  }
  .lit {
    background: var(--accent);
    color: var(--bg);
    border-color: var(--accent);
    box-shadow: inset 0 0 0 3px var(--bg);
  }
  .off .phone {
    border-style: dashed;
  }
  .power,
  footer {
    grid-column: 1/-1;
  }
  .power {
    font-variant-numeric: tabular-nums;
  }
  .cell {
    display: inline-block;
    position: relative;
    border: 1px solid;
    border-radius: 3px;
    width: 22px;
    height: 12px;
    padding: 2px;
    margin-right: 2px;
  }
  .cell:after {
    content: "";
    position: absolute;
    top: 3px;
    right: -3px;
    background: currentColor;
    width: 1px;
    height: 4px;
  }
  .cell span {
    display: block;
    background: currentColor;
    height: 100%;
    max-width: 100%;
  }
  footer {
    border-top: 1px solid var(--line);
    padding-top: 15px;
    gap: 6px;
  }
  footer button {
    padding: 7px 10px;
    font-size: 13px;
  }
  .detail {
    margin-left: auto;
    border: 0;
    color: var(--accent);
    padding-right: 0;
  }
  .off .detail {
    color: var(--text);
  }
  .recent {
    margin-top: 4px;
  }
  .recent header {
    padding-bottom: 7px;
  }
  .recent h2 {
    font-size: 16px;
  }
  .record {
    display: flex;
    gap: 22px;
    padding: 10px 2px;
    border-top: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
  time {
    font-variant-numeric: tabular-nums;
    color: var(--sub);
  }
  .record span:last-child {
    margin-left: auto;
    white-space: nowrap;
  }
  .empty {
    grid-column: 1/-1;
  }
  article {
    container: card / inline-size;
  }
  @container card (max-width:216px) {
    footer button :global(svg) {
      display: none;
    }
  }
  @container card (max-width:194px) {
    footer {
      flex-wrap: wrap;
    }
  }

  .empty h2 {
    margin: 12px 0 4px;
    color: var(--text);
  }
  .empty button {
    margin: 20px 3px 0;
  }
  @container board (min-width:540px) {
    .single article {
      grid-template-columns: minmax(134px, 26%) minmax(0, 1fr);
      grid-template-rows: auto auto auto auto;
      gap: 12px 32px;
      padding: 25px 32px;
    }
    .single article header,
    .single .power,
    .single footer,
    .single article section {
      grid-column: 2;
    }
    .single .phone {
      grid-row: 1/5;
      grid-column: 1;
      justify-self: center;
      width: 78px;
      border-radius: 14px;
    }
    .single .phone.tablet {
      width: min(135px, 100%);
    }
    .single .phone :global(svg) {
      width: 34px;
      height: 34px;
    }
    .single .phone span {
      width: 7px;
      height: 7px;
    }
    .single .phone b {
      height: 3px;
    }
    .single .identity {
      font-size: 26px;
    }
    .single article section {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 6px 14px;
    }
    .single .power {
      justify-content: flex-start;
      gap: 22px;
    }
    .single footer {
      margin-top: 6px;
      gap: 10px;
    }
    .single footer button {
      font-size: 14px;
      padding: 7px 14px;
    }
    .single footer .detail {
      background: var(--accent);
      color: var(--bg);
      font-weight: 650;
    }
  }
  @container board (min-width:736px) and (max-width:940px) {
    .deck:not(.single) article {
      padding: 16px;
    }
    .deck:not(.single) footer button {
      padding: 6px 8px;
    }
  }
  @container board (max-width:950px) {
    .deck:not(.single) footer button {
      padding: 6px;
      gap: 4px;
    }
    .deck:not(.single) footer {
      gap: 5px;
    }
  }
  @container board (max-width:540px) {
    .record {
      gap: 10px;
      font-size: 13px;
    }
  }
</style>
