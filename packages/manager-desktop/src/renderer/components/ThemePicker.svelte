<script lang="ts">
  import { store, deviceName } from "../lib/store.svelte";
  import Layers from "@lucide/svelte/icons/layers";
  let dialog = $state<HTMLDialogElement>();
  let selected = $state<string[]>([]);
  let name = $state("");
  let scope = $state("");
  const choices = $derived([
    ...new Set([
      ...store.groups.filter((g) => g.assigned).map((g) => g.groupId),
      ...store.snapshot.devices
        .map((d) => d.device.groupId)
        .filter((id): id is string => typeof id === "string" && !!id),
    ]),
  ]);
  function open() {
    scope = store.themeKey;
    selected = [];
    name = "";
    dialog?.showModal();
  }
  function apply(reset: boolean) {
    if (
      scope !== store.themeKey ||
      store.settings?.role !== "admin" ||
      !selected.length
    )
      return;
    const key = name.trim();
    if (!reset && (!key || key === "미지정")) return;
    const assignments = new Map(Object.entries(store.themes.assignments));
    for (const id of selected) {
      const d = store.snapshot.devices.find((d) => d.deviceId === id);
      if (!d) {
        store.toast("warn", "기기 목록이 바뀌었습니다. 다시 선택하세요.");
        dialog?.close();
        return;
      }
      const source = String(d.device.groupId ?? "");
      if (reset || source === key) assignments.delete(id);
      else assignments.set(id, { source, name: key });
    }
    if (
      store.saveThemes({
        assignments: Object.fromEntries(assignments),
        focus: "",
        folded: reset ? [] : store.themes.folded.filter((n) => n !== key),
      })
    )
      dialog?.close();
  }
</script>

{#if store.groups.length > 1}
  <select
    aria-label="테마 보기"
    value={store.focus}
    onchange={(e) => store.saveThemes({ focus: e.currentTarget.value })}
  >
    <option value="">전체 테마</option>
    {#each store.groups as g (g.groupId)}<option value={g.groupId}
        >{g.groupId} · {g.devices.length}대</option
      >{/each}
  </select>
{/if}
{#if store.settings?.role === "admin" && store.groups.length}
  <button onclick={open}><Layers size={15} />테마 편집</button>
  <dialog bind:this={dialog} aria-labelledby="theme-title">
    <form
      onsubmit={(e) => {
        e.preventDefault();
        apply(false);
      }}
    >
      <h2 id="theme-title">테마 편집</h2>
      <p class="sub">
        같은 테마로 묶을 기기를 선택하세요. 이 PC의 기기 현황, 세션, 명령 대상에
        적용됩니다. 기기에 등록된 그룹 ID는 유지됩니다.
      </p>
      <div class="devices">
        {#each store.snapshot.devices as d (d.deviceId)}
          <label
            ><input
              type="checkbox"
              bind:group={selected}
              value={d.deviceId}
            /><span>{deviceName(d)}<small>{d.deviceId}</small></span><span
              class="sub">{store.themeName(d)}</span
            ></label
          >
        {/each}
      </div>
      <label class="field"
        >테마 이름<input
          list="known-themes"
          bind:value={name}
          maxlength="40"
          placeholder="새 이름을 입력하거나 기존 테마 선택"
        /></label
      >
      <datalist id="known-themes"
        >{#each choices as choice}<option value={choice}
          ></option>{/each}</datalist
      >
      {#if name.trim() === "미지정"}<span class="tone-warn"
          >미지정은 예약된 이름입니다.</span
        >{/if}
      <div class="row">
        <button
          type="button"
          class="ghost sub"
          disabled={!selected.length}
          onclick={() => apply(true)}>등록 그룹으로 복원</button
        ><span class="spacer"></span>
        <button type="button" onclick={() => dialog?.close()}>취소</button>
        <button
          class="primary"
          disabled={!selected.length ||
            !name.trim() ||
            name.trim() === "미지정"}>{selected.length}대 적용</button
        >
      </div>
    </form>
  </dialog>
{/if}

<style>
  select {
    max-width: 180px;
  }
  dialog {
    top: var(--titlebar);
    max-height: calc(100dvh - var(--titlebar) - 32px);
    background: var(--panel);
    color: var(--text);
    width: min(500px, 90vw);
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 24px;
  }
  dialog::backdrop {
    background: #0009;
  }
  form,
  .field {
    display: grid;
    gap: 16px;
  }
  .field {
    gap: 6px;
  }
  p {
    margin: 0;
    line-height: 1.6;
  }
  .devices {
    max-height: 40vh;
    overflow: auto;
    border-block: 1px solid var(--line);
  }
  .devices label {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 10px 6px;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .devices label:hover,
  .devices label:has(:checked) {
    background: var(--panel-2);
  }
  small {
    display: block;
    color: var(--sub);
  }
  .devices .sub {
    max-width: 150px;
  }
</style>
