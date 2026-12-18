<script lang="ts">
  import Badge from "../components/Badge.svelte";
  import { commandStatus, json, time } from "../lib/format";
  import { api, store } from "../lib/store.svelte";

  let deviceFilter = $state("");
  let toneFilter = $state("");
  let typeFilter = $state("");
  let expanded = $state<string | null>(null);

  const history = $derived(store.snapshot.history);
  const filtered = $derived(
    history.filter(
      (record) =>
        (!deviceFilter || record.deviceId === deviceFilter) &&
        (!toneFilter || commandStatus(record.status).tone === toneFilter) &&
        (!typeFilter || record.type.includes(typeFilter)),
    ),
  );
  const summary = $derived.by(() => {
    const counts = { ok: 0, bad: 0, warn: 0, info: 0, muted: 0 };
    for (const record of history) counts[commandStatus(record.status).tone]++;
    const latencies = history
      .filter((r) => r.respondedAt && commandStatus(r.status).tone === "ok")
      .map((r) => r.respondedAt! - r.issuedAt);
    const avg = latencies.length
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : undefined;
    return { counts, avg };
  });
  const deviceIds = $derived(
    [...new Set(history.map((record) => record.deviceId))].sort(),
  );

  async function exportReport() {
    const result = await api.exportReport();
    if (!result.ok)
      store.toast("bad", result.error ?? "내보내기에 실패했습니다.");
  }
</script>

<div class="stack">
  <header class="row">
    <h1>명령 기록</h1>
    <span class="spacer"></span>
    <button onclick={exportReport}>JSON으로 내보내기</button>
  </header>

  <section class="stats">
    <div class="panel stat">
      <span class="sub small">전체 명령</span><strong>{history.length}</strong>
    </div>
    <div class="panel stat">
      <span class="sub small">성공</span><strong class="tone-ok"
        >{summary.counts.ok}</strong
      >
    </div>
    <div class="panel stat">
      <span class="sub small">실패</span><strong class="tone-bad"
        >{summary.counts.bad}</strong
      >
    </div>
    <div class="panel stat">
      <span class="sub small">시간 초과</span><strong class="tone-warn"
        >{summary.counts.warn}</strong
      >
    </div>
    <div class="panel stat">
      <span class="sub small">대기 · 처리 중</span><strong class="tone-info"
        >{summary.counts.info}</strong
      >
    </div>
    <div class="panel stat">
      <span class="sub small">건너뜀</span><strong class="tone-muted"
        >{summary.counts.muted}</strong
      >
    </div>
    <div class="panel stat">
      <span class="sub small">평균 응답</span><strong
        >{summary.avg === undefined ? "—" : `${summary.avg}ms`}</strong
      >
    </div>
  </section>

  <section class="panel">
    <header>
      <h2>전송 내역</h2>
      <div class="row">
        <input
          aria-label="명령 검색"
          placeholder="명령 종류"
          bind:value={typeFilter}
        />
        <select aria-label="기기 필터" bind:value={deviceFilter}>
          <option value="">모든 기기</option>
          {#each deviceIds as id (id)}<option value={id}>{id}</option>{/each}
        </select>
        <select aria-label="결과 필터" bind:value={toneFilter}>
          <option value="">모든 결과</option>
          <option value="ok">성공</option>
          <option value="bad">실패</option>
          <option value="warn">시간 초과</option>
          <option value="info">대기 · 처리 중</option>
          <option value="muted">건너뜀</option>
        </select>
      </div>
    </header>
    {#if filtered.length === 0}
      <div class="empty">
        기록이 없습니다. 이 앱이 보낸 명령만 기록되며 최근 500건을 보관합니다.
      </div>
    {:else}
      <table>
        <thead
          ><tr
            ><th>시각</th><th>기기</th><th>채널</th><th>명령</th><th>결과</th
            ><th>응답</th><th>메시지</th></tr
          ></thead
        >
        <tbody>
          {#each filtered as record (record.id)}
            {@const status = commandStatus(record.status)}
            <tr
              class="clickable"
              onclick={() =>
                (expanded = expanded === record.id ? null : record.id)}
            >
              <td
                ><button
                  class="small ghost mono"
                  aria-expanded={expanded === record.id}
                  onclick={(e) => {
                    e.stopPropagation();
                    expanded = expanded === record.id ? null : record.id;
                  }}>{time(record.issuedAt)}</button
                ></td
              >
              <td class="mono small">{record.deviceId}</td>
              <td class="sub small">{record.channel}</td>
              <td>{record.type}</td>
              <td><Badge tone={status.tone} label={status.label} /></td>
              <td class="small"
                >{record.respondedAt
                  ? `${record.respondedAt - record.issuedAt}ms`
                  : "—"}</td
              >
              <td class="sub small">{record.error ?? ""}</td>
            </tr>
            {#if expanded === record.id}
              <tr>
                <td colspan="7">
                  <div class="detail">
                    <div>
                      <h3>인자</h3>
                      <pre>{json(record.args)}</pre>
                    </div>
                    <div>
                      <h3>결과</h3>
                      <pre>{json(record.result)}</pre>
                    </div>
                  </div>
                  <p class="sub small mono">
                    id {record.id} · batch {record.batchId}
                  </p>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    {/if}
  </section>
</div>

<style>
  .stats {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 0;
    border-block: 1px solid var(--rule);
    margin-bottom: 12px;
    padding-block: 15px;
  }
  .stats .stat + .stat {
    border: 0;
    border-left: 1px solid var(--line);
    padding-block: 3px;
  }
  .stat {
    display: grid;
    gap: 4px;
    padding: 3px 14px;
  }
  .stat strong {
    font-size: 24px;
    font-weight: 550;
  }
  .detail {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
</style>
