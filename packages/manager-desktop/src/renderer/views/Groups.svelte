<script lang="ts">
  import ThemePicker from "../components/ThemePicker.svelte";
  import Badge from "../components/Badge.svelte";
  import { READINESS, sessionId, type Tone } from "../lib/format";
  import { deviceName, store, type GroupView } from "../lib/store.svelte";

  let sessionInputs = $state<Record<string, string>>({});

  function readiness(group: GroupView): { tone: Tone; label: string } {
    const total = group.devices.length;
    if (group.sessions.length > 1)
      return { tone: "bad", label: `세션 불일치 (${group.sessions.length}개)` };
    if (group.sessions.length && group.ready !== total)
      return { tone: "warn", label: "세션 중 연결 확인 필요" };
    if (group.sessions.length === 1)
      return { tone: "info", label: "세션 진행 중" };
    if (
      group.devices.some(
        (d) => d.runtime.status !== "mounted" || d.runtime.webview === "stale",
      )
    )
      return { tone: "warn", label: "실행 상태 확인 필요" };
    if (
      group.devices.some(
        (d) =>
          Array.isArray(d.runtime.mqtt) &&
          d.runtime.mqtt.some(
            (m) => m.ready === false || m.state !== "connected",
          ),
      )
    )
      return { tone: "warn", label: "MQTT 연결 또는 구독 점검" };
    if (
      group.devices.some(
        (d) => Number(d.device.battery) < 0.2 && !d.device.charging,
      )
    )
      return { tone: "warn", label: "충전 필요" };
    if (
      group.builds.some((b) =>
        group.builds.some(
          (c) => c !== b && c.split("@")[0] === b.split("@")[0],
        ),
      )
    )
      return { tone: "warn", label: "프로젝트 버전 불일치" };
    if (group.ready === total) return { tone: "ok", label: "세션 시작 가능" };
    if (group.ready === 0)
      return { tone: "bad", label: "명령 가능한 기기 없음" };
    return { tone: "warn", label: `${total - group.ready}대 미준비` };
  }

  const defaults = new Map<string, string>();

  function nextSession(group: GroupView): string {
    const typed = sessionInputs["theme:" + group.groupId];
    if (typed !== undefined) return typed;
    let fallback = defaults.get(group.groupId);
    if (!fallback) {
      fallback = sessionId(group.assigned ? group.groupId : "session");
      defaults.set(group.groupId, fallback);
    }
    return fallback;
  }

  function act(
    group: GroupView,
    type: string,
    args: Record<string, unknown> = {},
    confirmText?: string,
  ) {
    if (confirmText && !confirm(confirmText)) return;
    void store.send(store.groupTarget(group), type, args);
    if (type === "session.start")
      sessionInputs["theme:" + group.groupId] = sessionId(group.groupId);
  }
</script>

<div class="stack">
  <header class="row">
    <h1>테마 · 세션</h1>
    <span class="spacer"></span><ThemePicker />
  </header>

  {#if store.groups.length === 0}
    <div class="panel empty">표시할 테마가 없습니다.</div>
  {/if}

  {#each store.groups.filter((g) => !store.focus || g.groupId === store.focus) as group (group.groupId)}
    {@const state = readiness(group)}
    <section class="panel group">
      <header>
        <div class="row">
          <h2>{group.groupId}</h2>
          {#if !group.assigned}<span class="chip">테마 미지정 기기</span>{/if}
          <Badge tone={state.tone} label={state.label} />
        </div>
        <div class="row sub small">
          <span>기기 {group.devices.length}</span>
          <span>온라인 {group.online}</span>
          <span>명령 가능 {group.ready}</span>
        </div>
      </header>

      <div class="bar readiness" title="명령 가능 기기 비율">
        <span
          style:width="{group.devices.length
            ? (group.ready / group.devices.length) * 100
            : 0}%"
        ></span>
      </div>

      <div class="row meta">
        <span class="sub small">빌드</span>
        {#each group.builds as build (build)}<span class="chip">{build}</span
          >{:else}<span class="sub small">—</span>{/each}
        <span class="sub small">세션</span>
        {#each group.sessions as session (session)}<span class="chip mono"
            >{session}</span
          >{:else}<span class="sub small">없음</span>{/each}
      </div>

      <div class="members">
        {#each group.devices as device (device.deviceId)}
          <button class="member" onclick={() => store.open(device.deviceId)}>
            <span class="badge tone-{READINESS[device.readiness].tone}"
              >{deviceName(device)}</span
            >
          </button>
        {/each}
      </div>

      {#if store.settings?.role !== "viewer"}
        <div class="row controls">
          <input
            aria-label="세션 ID"
            class="mono session"
            value={nextSession(group)}
            oninput={(e) =>
              (sessionInputs["theme:" + group.groupId] = e.currentTarget.value)}
          />
          <button
            class="small ghost"
            onclick={() =>
              (sessionInputs["theme:" + group.groupId] = sessionId(
                group.assigned ? group.groupId : "session",
              ))}>새 ID</button
          >
          <button
            class="primary"
            disabled={state.tone !== "ok" || !nextSession(group).trim()}
            onclick={() =>
              act(group, "session.start", { sessionId: nextSession(group) })}
            >세션 시작</button
          >
          <button
            disabled={!group.ready || !group.sessions.length}
            onclick={() => act(group, "session.end")}>세션 종료</button
          >
          <button
            class="danger"
            disabled={!group.ready}
            onclick={() =>
              act(
                group,
                "project.reset",
                {},
                `${group.groupId} 테마의 프로젝트를 초기화할까요?`,
              )}>초기화</button
          >
          <span class="spacer"></span>
          <button
            disabled={!group.ready}
            onclick={() => act(group, "device.screen.wake")}>화면 켜기</button
          >
          <button
            disabled={!group.ready}
            onclick={() => act(group, "device.screen.sleep")}>화면 끄기</button
          >
          <button
            disabled={!group.ready}
            onclick={() => act(group, "device.identify")}>식별</button
          >
        </div>
      {/if}
    </section>
  {/each}
</div>

<style>
  .group {
    border-top: 1px solid var(--rule);
    padding-block: 20px 6px;
  }
  .group > header {
    margin-bottom: 8px;
  }
  .controls input {
    flex: 1;
    min-width: 140px;
  }
  .group .controls {
    border: 0;
    padding: 0;
  }
  .meta .chip {
    margin-right: 15px;
  }
  .readiness {
    margin: 4px 0 12px;
  }
  .meta {
    margin-bottom: 12px;
  }
  .members {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 14px;
  }
  .member {
    padding: 4px 10px;
    min-height: 30px;
  }
  .controls {
    border-top: 1px solid var(--line);
    padding-top: 12px;
  }
  .session {
    width: 260px;
  }
</style>
