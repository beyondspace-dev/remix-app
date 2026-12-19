<script lang="ts">
  import { json, time } from "../lib/format";
  import { store } from "../lib/store.svelte";

  let deviceFilter = $state("");
  let kindFilter = $state<"" | "log" | "event">("");
  let text = $state("");
  let paused = $state(false);
  let frozen = $state.raw(store.logs);
  let expanded = $state<number | null>(null);

  const source = $derived(paused ? frozen : store.logs);
  const deviceIds = $derived(
    [...new Set(source.map((entry) => entry.deviceId))].sort(),
  );
  const visible = $derived(
    source
      .filter(
        (entry) =>
          (!deviceFilter || entry.deviceId === deviceFilter) &&
          (!kindFilter || entry.kind === kindFilter) &&
          (!text || entry.message.toLowerCase().includes(text.toLowerCase())),
      )
      .slice(0, 1000),
  );

  function togglePause() {
    frozen = store.logs;
    paused = !paused;
  }

  function levelTone(level: string | undefined): string {
    const value = level?.toLowerCase();
    if (value === "error" || value === "fatal") return "tone-bad";
    if (value === "warn" || value === "warning") return "tone-warn";
    if (value === "debug" || value === "trace") return "tone-muted";
    return "";
  }
</script>

<div class="stack">
  <header class="row">
    <h1>실시간 로그</h1>
    <span class="sub small">{visible.length}건</span>
    <span class="spacer"></span>
    <input
      aria-label="메시지 검색"
      placeholder="메시지 검색"
      bind:value={text}
    />
    <select aria-label="기기 필터" bind:value={deviceFilter}>
      <option value="">모든 기기</option>
      {#each deviceIds as id (id)}<option value={id}>{id}</option>{/each}
    </select>
    <select aria-label="종류 필터" bind:value={kindFilter}>
      <option value="">로그 + 이벤트</option>
      <option value="log">로그</option>
      <option value="event">이벤트</option>
    </select>
    <button onclick={togglePause}>{paused ? "재개" : "일시정지"}</button>
    <button
      onclick={() => {
        store.logs = [];
        frozen = [];
        expanded = null;
        deviceFilter = "";
      }}>목록 비우기</button
    >
  </header>

  <section class="panel stream mono">
    {#each visible as entry (entry.seq)}
      <button
        class="line"
        onclick={() => (expanded = expanded === entry.seq ? null : entry.seq)}
      >
        <span class="sub">{time(entry.at)}</span>
        <span class="device">{entry.deviceId}</span>
        <span
          class="kind {entry.kind === 'event'
            ? 'tone-info'
            : levelTone(entry.level)}"
          >{entry.kind === "event"
            ? "EVENT"
            : (entry.level ?? "log").toUpperCase()}</span
        >
        <span class="message">{entry.message}</span>
      </button>
      {#if expanded === entry.seq}<pre>{json(
            entry.data ?? entry.message,
          )}</pre>{/if}
    {:else}
      <div class="empty">수신된 로그가 없습니다.</div>
    {/each}
  </section>
</div>

<style>
  .stream {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    border-top: 1px solid var(--rule);
    max-height: calc(100dvh - 198px);
    overflow: auto;
    padding: 0;
  }
  .line {
    display: grid;
    grid-template-columns: 70px 160px 60px 1fr;
    gap: 10px;
    text-align: left;
    background: none;
    border: 0;
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    padding: 12px 14px;
    font: inherit;
  }
  .line:hover {
    background: var(--panel-2);
  }
  .device {
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .message {
    white-space: pre-wrap;
    word-break: break-all;
  }
</style>
