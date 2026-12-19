<script lang="ts">
  import Badge from "../components/Badge.svelte";
  import { BROKER, errorText } from "../lib/format";
  import { api, store } from "../lib/store.svelte";

  const initial = store.settings;
  let url = $state(initial?.broker.url ?? "");
  let siteId = $state(initial?.broker.siteId ?? "");
  let username = $state(initial?.broker.username ?? "");
  let clientId = $state(initial?.broker.clientId ?? "");
  let password = $state("");
  let clearPassword = $state(false);
  let heartbeatStaleMs = $state(initial?.heartbeatStaleMs ?? 15000);
  let adbPath = $state(initial?.adbPath ?? "");
  let saving = $state(false);

  const settings = $derived(store.settings);
  const broker = $derived(BROKER[store.snapshot.broker.state]);
  const plaintext = $derived(/^(mqtt|ws):/i.test(url.trim()));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    try {
      const previousSite = store.settings?.broker.siteId;
      store.settings = await api.saveSettings({
        broker: {
          url: url.trim(),
          siteId: siteId.trim(),
          username: username.trim(),
          clientId: clientId.trim(),
        },
        adbPath: adbPath.trim(),
        heartbeatStaleMs: Number(heartbeatStaleMs),
        password: clearPassword ? null : password || undefined,
      });
      if (previousSite !== store.settings.broker.siteId)
        store.logs = await api.getLogs();
      password = "";
      clearPassword = false;
      store.toast("ok", "설정을 저장했습니다.");
    } catch (error) {
      store.toast("bad", errorText(error));
    } finally {
      saving = false;
    }
  }

  async function reconnect() {
    const result = await api.connect();
    if (!result.ok) store.toast("bad", result.error ?? "연결에 실패했습니다.");
  }
</script>

<div class="stack">
  <header class="row"><h1>설정</h1></header>

  <form class="stack" onsubmit={save}>
    <section class="panel">
      <header>
        <h2>MQTT 브로커</h2>
        <div class="row">
          <Badge tone={broker.tone} label={broker.label} />
          <button type="button" onclick={reconnect}
            >{store.connected ? "다시 연결" : "연결"}</button
          >
          <button
            type="button"
            disabled={!store.connected}
            onclick={() => api.disconnect()}>연결 해제</button
          >
        </div>
      </header>
      <div class="fields">
        <label class="field wide"
          >브로커 주소<input
            class="mono"
            bind:value={url}
            placeholder="mqtts://broker.example.com:8883"
          /></label
        >
        <label class="field"
          >사이트 ID<input class="mono" bind:value={siteId} /></label
        >
        <label class="field"
          >클라이언트 ID<input
            class="mono"
            bind:value={clientId}
            placeholder="비우면 자동 생성"
          /></label
        >
        <label class="field"
          >사용자 이름<input bind:value={username} autocomplete="off" /></label
        >
        <label class="field">
          비밀번호
          <input
            type="password"
            bind:value={password}
            disabled={clearPassword}
            autocomplete="new-password"
            placeholder={settings?.broker.hasPassword
              ? "주소나 계정 변경 시 다시 입력"
              : "저장된 비밀번호 없음"}
          />
        </label>
        <label class="check">
          <input
            type="checkbox"
            bind:checked={clearPassword}
            disabled={!settings?.broker.hasPassword}
          /> 저장된 비밀번호 삭제
        </label>
      </div>
      <p class="sub small">
        MQTT 3.1.1 · 구독 <span class="mono"
          >remixapp/v1/{siteId || "사이트"}/devices/+/…</span
        > · 명령은 QoS 1, retain 없이 전송됩니다.
      </p>
      {#if plaintext}<div class="notice warn">
          암호화되지 않은 연결입니다. 운영 환경에서는 mqtts:// 사용을
          권장합니다.
        </div>{/if}
      {#if settings && !settings.secureStorage}<div class="notice bad">
          OS 보안 저장소(safeStorage)를 사용할 수 없어 비밀번호를 저장할 수
          없습니다.
        </div>{/if}
    </section>

    <section class="panel">
      <header><h2>기기 상태 판정</h2></header>
      <div class="fields">
        <label class="field"
          >하트비트 만료 (ms)<input
            type="number"
            min="3000"
            max="300000"
            step="1000"
            bind:value={heartbeatStaleMs}
          /></label
        >
      </div>
      <p class="sub small">
        마지막 하트비트 이후 이 시간이 지나거나 presence와 heartbeat의 부트 ID가
        다르면 명령을 보내지 않습니다.
      </p>
    </section>

    <section class="panel">
      <header><h2>ADB</h2></header>
      <p class="sub small">
        ADB가 없으면 Windows용 Platform-Tools를 내려받아 압축을 풀고 adb.exe를
        선택한 뒤 설정을 저장하세요.
      </p>
      <div class="row">
        <button
          type="button"
          onclick={() =>
            api
              .openPlatformTools()
              .catch((error) => store.toast("bad", errorText(error)))}
          >Platform-Tools 다운로드</button
        >
        <button
          type="button"
          onclick={async () => {
            try {
              adbPath = (await api.pickAdb()) ?? adbPath;
            } catch (error) {
              store.toast("bad", errorText(error));
            }
          }}>adb.exe 선택</button
        >
      </div>
      <div class="fields">
        <label class="field wide"
          >adb 실행 파일 경로<input
            class="mono"
            bind:value={adbPath}
            placeholder="비우면 ANDROID_HOME, PATH 등에서 자동 탐색"
          /></label
        >
      </div>
      <p class="sub small">
        현재 사용 중: <span class="mono">{store.adb.adbPath ?? "—"}</span>
      </p>
    </section>

    <div class="row">
      <button class="primary" type="submit" disabled={saving}
        >{saving ? "저장 중…" : "설정 저장"}</button
      >
    </div>
  </form>
</div>

<style>
  form.stack {
    border-top: 1px solid var(--rule);
    gap: 0;
  }
  form section.panel {
    display: grid;
    grid-template-columns: minmax(175px, 22%) 1fr;
    gap: 12px 24px;
    padding: 25px 0;
  }
  section.panel > header {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: start;
    grid-row: 1 / span 4;
  }
  section.panel > header .row {
    display: grid;
    justify-items: start;
  }
  form > div.row {
    border-top: 1px solid var(--line);
    padding-top: 18px;
    justify-content: end;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px 16px;
    align-items: end;
  }
  .wide {
    grid-column: span 2;
  }
</style>
