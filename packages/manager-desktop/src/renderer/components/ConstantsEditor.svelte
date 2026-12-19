<script lang="ts">
  import { untrack } from "svelte";
  import { isRecord } from "../../shared/protocol";
  import { str } from "../lib/format";
  import { store } from "../lib/store.svelte";

  let {
    config,
    deviceId,
    enabled,
    apply,
  }: {
    config: Record<string, unknown>;
    deviceId: string;
    enabled: boolean;
    apply: (values: Record<string, string>) => void;
  } = $props();

  const fields = $derived(
    (Array.isArray(config.constants) ? config.constants : []).flatMap(
      (item) => {
        if (
          !isRecord(item) ||
          typeof item.id !== "string" ||
          !/^[A-Za-z][A-Za-z0-9_]*$/.test(item.id)
        )
          return [];
        const meta = isRecord(item.metadata) ? item.metadata : {};
        const choices: unknown[] =
          meta.type === "boolean"
            ? ["true", "false"]
            : Array.isArray(meta.options)
              ? meta.options
              : [];
        return [
          {
            id: item.id,
            required: item.required === true,
            fallback:
              typeof item.default === "string" ? item.default : undefined,
            meta,
            options: choices.flatMap((c) =>
              typeof c === "string"
                ? [{ value: c, label: c }]
                : isRecord(c) && typeof c.value === "string"
                  ? [{ value: c.value, label: str(c.label) ?? c.value }]
                  : [],
            ),
          },
        ];
      },
    ),
  );
  function readValues(input: unknown) {
    if (!isRecord(input)) throw Error("설정 형식이 올바르지 않습니다.");
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries(input)) {
      if (
        typeof value !== "string" ||
        !fields.some((f) => f.id === key && !f.meta.sensitive)
      )
        throw Error("복원할 수 없는 항목 " + key);
      values[key] = value;
    }
    return values;
  }
  let values = $state(untrack(() => readValues(config.overrides ?? {})));

  function backup() {
    const content = JSON.stringify(
      { projectId: config.projectId, overrides: values },
      null,
      2,
    );
    const url = URL.createObjectURL(
      new Blob([content], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = deviceId + "-constants.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }
  async function load(file?: File) {
    if (!file) return;
    try {
      if (file.size > 65536)
        throw Error("64 KB 이하의 설정 파일을 선택하세요.");
      const input: unknown = JSON.parse(await file.text());
      if (!isRecord(input) || input.projectId !== config.projectId)
        throw Error("이 프로젝트의 백업 파일을 선택하세요.");
      values = readValues(input.overrides);
      store.toast("ok", "백업을 불러왔습니다. 값을 확인한 뒤 적용하세요.");
    } catch (error) {
      store.toast("bad", String(error));
    }
  }
</script>

{#if fields.length}
  <form
    class="stack"
    onsubmit={(event) => {
      event.preventDefault();
      if (
        enabled &&
        confirm(
          deviceId + " 장치의 설정을 저장하고 프로젝트를 다시 시작할까요?",
        )
      )
        apply({ ...values });
    }}
  >
    {#each fields as field}
      {@const meta = field.meta}
      {@const custom = Object.hasOwn(values, field.id)}
      {@const value = custom ? values[field.id] : (field.fallback ?? "")}
      <div class="row">
        <label class="field" style="flex:1">
          <span
            >{str(meta.group) ? str(meta.group) + " · " : ""}{str(meta.label) ??
              field.id}{field.required ? " *" : ""}</span
          >
          {#if meta.sensitive}
            <span class="sub small"
              >기기 관리자 화면에서만 편집할 수 있습니다.</span
            >
          {:else if field.options.length}
            <select
              {value}
              disabled={!enabled}
              required={field.required}
              onchange={(e) => (values[field.id] = e.currentTarget.value)}
            >
              <option value="">선택</option>
              {#each field.options as option}<option value={option.value}
                  >{option.label}</option
                >{/each}
            </select>
          {:else}
            <input
              {value}
              disabled={!enabled}
              required={field.required &&
                (!custom || meta.allowEmpty === false)}
              placeholder={str(meta.placeholder) ?? field.id}
              inputmode={meta.type === "number" ? "decimal" : "text"}
              oninput={(e) => (values[field.id] = e.currentTarget.value)}
            />
          {/if}
          {#if str(meta.description)}<span class="sub small"
              >{str(meta.description)}</span
            >{/if}
        </label>
        {#if !meta.sensitive}<button
            type="button"
            disabled={!enabled || !custom}
            onclick={() => delete values[field.id]}>기본값</button
          >{/if}
      </div>
    {/each}
    <div class="row">
      <button type="button" onclick={backup}>설정 백업</button>
      <label class="field"
        >백업 불러오기<input
          type="file"
          accept=".json"
          disabled={!enabled}
          onchange={(e) => void load(e.currentTarget.files?.[0])}
        /></label
      >
      <button class="primary" disabled={!enabled} type="submit"
        >상수 적용</button
      >
    </div>
  </form>
{:else}
  <p class="sub small">이 프로젝트에 설정할 상수가 없습니다.</p>
{/if}
