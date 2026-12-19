<script lang="ts">
  import type { CommandSpec, ParamSpec } from "../../shared/protocol";

  interface Props {
    spec: CommandSpec;
    initial?: Record<string, unknown>;
    submitLabel?: string;
    disabled?: boolean;
    onsubmit: (args: Record<string, unknown>) => void;
  }

  let {
    spec,
    initial = {},
    submitLabel = "실행",
    disabled = false,
    onsubmit,
  }: Props = $props();

  const params = $derived(Object.entries(spec.parameters ?? {}));
  import { untrack } from "svelte";
  const isNumeric = (p: ParamSpec) =>
    p.type === "number" || p.type === "integer";
  const isText = (p: ParamSpec) => p.type === "string" || p.type === "pin";
  const isRange = (p: ParamSpec) =>
    isNumeric(p) && p.min !== undefined && p.max !== undefined;

  let values = $state<Record<string, any>>(
    Object.fromEntries(
      untrack(() => params).map(([key, p]) => {
        const value = initial[key];
        if (value !== undefined)
          return [
            key,
            isNumeric(p) || p.type === "boolean" || isText(p)
              ? value
              : JSON.stringify(value, null, 2),
          ];
        if (p.type === "boolean") return [key, false];
        if (isRange(p)) return [key, ((p.min ?? 0) + (p.max ?? 1)) / 2];
        return [key, ""];
      }),
    ),
  );
  let error = $state("");

  function fail(text: string) {
    error = text;
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    error = "";
    const args: Record<string, unknown> = {};
    for (const [key, p] of params) {
      const raw = values[key];
      const label = p.label ?? key;
      if (raw === "" || raw === undefined || raw === null) {
        if (p.required) return fail(`${label}을(를) 입력하세요.`);
        continue;
      }
      if (isNumeric(p)) {
        const n = Number(raw);
        if (!Number.isFinite(n)) return fail(`${label}: 숫자를 입력하세요.`);
        args[key] = n;
      } else if (p.type === "boolean") {
        args[key] = raw === true;
      } else if (isText(p)) {
        args[key] = String(raw);
      } else {
        try {
          args[key] = JSON.parse(String(raw));
        } catch {
          return fail(`${label}: 올바른 JSON이 아닙니다.`);
        }
      }
    }
    onsubmit(args);
  }
</script>

<form class="form" onsubmit={submit}>
  {#each params as [key, p] (key)}
    {#if p.type === "boolean"}
      <label class="check"
        ><input type="checkbox" bind:checked={values[key]} />
        {p.label ?? key}</label
      >
    {:else if isRange(p)}
      <label class="field">
        <span
          >{p.label ?? key}
          <b class="value">{Number(values[key]).toFixed(2)}</b></span
        >
        <input
          type="range"
          min={p.min}
          max={p.max}
          step={p.step ?? 0.01}
          bind:value={values[key]}
        />
      </label>
    {:else if isNumeric(p)}
      <label class="field"
        >{p.label ?? key}<input
          type="number"
          min={p.min}
          max={p.max}
          step={p.step ?? (p.type === "integer" ? 1 : "any")}
          bind:value={values[key]}
        /></label
      >
    {:else if isText(p)}
      <label class="field"
        >{p.label ?? key}<input
          type="text"
          inputmode={p.type === "pin" ? "numeric" : undefined}
          maxlength={p.type === "pin" ? 12 : undefined}
          autocomplete="off"
          bind:value={values[key]}
        /></label
      >
    {:else}
      <label class="field"
        >{p.label ?? key} <span class="sub small">(JSON)</span><textarea
          rows="5"
          bind:value={values[key]}
        ></textarea></label
      >
    {/if}
  {/each}
  {#if error}<div class="notice bad">{error}</div>{/if}
  <div class="row">
    <button class="primary" type="submit" {disabled}>{submitLabel}</button>
  </div>
</form>

<style>
  .form {
    display: grid;
    gap: 10px;
  }
  .value {
    color: var(--text);
    font-weight: 600;
    margin-left: 6px;
  }
</style>
