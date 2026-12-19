<script lang="ts">
  import {
    channelOf,
    commandTopic,
    HOST_COMMANDS,
    type Channel,
    type CommandDispatch,
    type CommandSpec,
    type CommandTarget,
  } from "../../shared/protocol";
  import Badge from "../components/Badge.svelte";
  import CommandForm from "../components/CommandForm.svelte";
  import { READINESS } from "../lib/format";
  import { deviceName, store } from "../lib/store.svelte";

  const hostCommands = $derived(
    HOST_COMMANDS.filter(
      (spec) =>
        store.settings?.role === "admin" ||
        commandTopic("host", spec.type) !== "admin",
    ),
  );
  let mode = $state<"group" | "devices">("group");
  let groupId = $state("");
  let picked = $state<string[]>([]);
  let commandKey = $state("");
  let dispatch = $state<CommandDispatch | undefined>();
  let sending = $state(false);

  const assignedGroups = $derived(
    store.groups.filter((group) => group.assigned),
  );
  const theme = $derived(assignedGroups.find((g) => g.groupId === groupId));
  const targetDevices = $derived(
    mode === "group"
      ? (theme?.devices ?? [])
      : store.snapshot.devices.filter((device) =>
          picked.includes(device.deviceId),
        ),
  );
  const projectCommands = $derived.by(() => {
    const map = new Map<string, CommandSpec>();
    for (const device of targetDevices)
      for (const spec of device.capabilities)
        map.set(`${channelOf(spec)}:${spec.type}`, spec);
    return [...map.entries()];
  });
  const selected = $derived.by(
    (): { channel: Channel; spec: CommandSpec } | undefined => {
      const [channel, type] = splitKey(commandKey);
      const fromDevices = projectCommands.find(
        ([key]) => key === commandKey,
      )?.[1];
      if (fromDevices)
        return { channel: channelOf(fromDevices), spec: fromDevices };
      const host =
        channel === "host"
          ? hostCommands.find((spec) => spec.type === type)
          : undefined;
      return host ? { channel: "host", spec: host } : undefined;
    },
  );
  const target = $derived<CommandTarget | undefined>(
    mode === "group"
      ? theme
        ? store.groupTarget(theme)
        : undefined
      : picked.length
        ? { kind: "devices", deviceIds: [...picked] }
        : undefined,
  );
  const readyCount = $derived(
    targetDevices.filter((device) => device.readiness === "ready").length,
  );

  function splitKey(key: string): [string, string] {
    const index = key.indexOf(":");
    return [key.slice(0, index), key.slice(index + 1)];
  }

  async function submit(args: Record<string, unknown>) {
    if (!target || !selected) return;
    if (
      (readyCount > 1 ||
        [
          "project.reset",
          "project.reload",
          "project.rollback",
          "project.constants.set",
          "device.adminPin.clear",
        ].includes(selected.spec.type)) &&
      !confirm(
        (selected.spec.label ?? selected.spec.type) +
          " 명령을 " +
          readyCount +
          "대에 보낼까요?",
      )
    )
      return;
    sending = true;
    dispatch = await store.send(
      target,
      selected.spec.type,
      args,
      selected.channel,
    );
    sending = false;
  }

  function toggleAll() {
    picked =
      picked.length === store.snapshot.devices.length
        ? []
        : store.snapshot.devices.map((device) => device.deviceId);
  }
</script>

<div class="stack">
  <header class="row"><h1>명령 전송</h1></header>

  <div class="layout">
    <section class="panel">
      <header>
        <h2>대상 선택</h2>
        <div class="row">
          <label class="check"
            ><input type="radio" bind:group={mode} value="group" /> 테마</label
          >
          <label class="check"
            ><input type="radio" bind:group={mode} value="devices" /> 기기 선택</label
          >
        </div>
      </header>
      {#if mode === "group"}
        <select aria-label="대상 테마" bind:value={groupId}>
          <option value="">테마를 선택하세요</option>
          {#each assignedGroups as group (group.groupId)}<option
              value={group.groupId}
              >{group.groupId} ({group.ready}/{group.devices.length})</option
            >{/each}
        </select>
      {:else}
        <div class="row">
          <button class="small" onclick={toggleAll}>전체 선택/해제</button><span
            class="sub small">{picked.length}대 선택</span
          >
        </div>
      {/if}
      <div class="device-list">
        {#each mode === "group" ? targetDevices : store.snapshot.devices as device (device.deviceId)}
          <label class="device">
            {#if mode === "devices"}<input
                type="checkbox"
                bind:group={picked}
                value={device.deviceId}
              />{/if}
            <span class="grow"
              >{deviceName(device)}
              <span class="sub small mono">{device.deviceId}</span></span
            >
            <Badge
              tone={READINESS[device.readiness].tone}
              label={READINESS[device.readiness].label}
            />
          </label>
        {:else}
          <p class="sub small">
            {mode === "group" && !groupId
              ? "테마를 선택하면 소속 기기가 표시됩니다."
              : "대상 기기가 없습니다."}
          </p>
        {/each}
      </div>
    </section>

    <section class="panel stack">
      <header>
        <h2>보낼 명령</h2>
        <span class="sub small"
          >명령 가능 {readyCount} / {targetDevices.length}</span
        >
      </header>
      <select aria-label="명령" bind:value={commandKey}>
        <option value="">명령 선택</option>
        <optgroup label="호스트 명령">
          {#each hostCommands as spec (spec.type)}<option
              value="host:{spec.type}">{spec.label} ({spec.type})</option
            >{/each}
        </optgroup>
        {#if projectCommands.length}
          <optgroup label="프로젝트 명령">
            {#each projectCommands as [key, spec] (key)}<option value={key}
                >{spec.label ?? spec.type} ({spec.type})</option
              >{/each}
          </optgroup>
        {/if}
      </select>

      {#if selected}
        {#key commandKey}
          <CommandForm
            spec={selected.spec}
            submitLabel="{readyCount}대에 전송"
            disabled={!target || !readyCount || sending || !store.connected}
            onsubmit={submit}
          />
        {/key}
      {/if}
      <div class="notice info">
        응답이 확인된 기기에만 전송합니다. 5초가 지난 명령은 실행되지 않습니다.
      </div>

      {#if dispatch}
        <h3>전송 결과</h3>
        <table>
          <tbody>
            {#each dispatch.results as result (result.deviceId)}
              <tr>
                <td class="mono">{result.deviceId}</td>
                <td
                  ><Badge
                    tone={result.ok ? "ok" : "muted"}
                    label={result.ok ? "전송됨" : "건너뜀"}
                  /></td
                >
                <td class="sub small">{result.reason ?? ""}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <button class="small" onclick={() => (store.view = "reports")}
          >명령 기록에서 응답 확인</button
        >
      {/if}
    </section>
  </div>
</div>

<style>
  .layout {
    display: grid;
    grid-template-columns: minmax(320px, 1fr) 1.3fr;
    gap: 0;
    border-block: 1px solid var(--rule);
  }
  .layout > section {
    padding: 24px 26px 28px 0;
    min-height: 360px;
  }
  .layout > section + section {
    padding-inline: 26px 0;
    border-top: none;
    border-left: 1px solid var(--line);
  }
  select {
    width: 100%;
  }
  .device .grow {
    display: grid;
    gap: 3px;
  }
  .device:has(:checked) {
    color: var(--accent);
  }
  .device-list p {
    padding: 30px 0;
    text-align: center;
  }
  .layout .notice {
    background: none;
    padding: 0;
    border: 0;
    color: var(--sub);
  }
  .layout section header {
    min-height: 36px;
  }
  .layout section.stack {
    gap: 16px;
  }
  .layout .stack header {
    margin: 0;
  }
  .layout :global(.form) {
    gap: 20px;
  }
  .layout :global(.form .primary) {
    min-width: 130px;
  }

  .device-list {
    display: grid;
    gap: 4px;
    margin-top: 10px;
    max-height: 60vh;
    overflow: auto;
  }
  .device {
    display: flex;
    gap: 8px;
    align-items: center;

    border-bottom: 1px solid var(--line);
    padding: 13px 0;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
</style>
