<script lang="ts">
  import { onMount } from "svelte";
  import type { HostRelease } from "../../shared/protocol";
  import { api } from "../lib/store.svelte";
  import { errorText } from "../lib/format";
  import QrCode from "@lucide/svelte/icons/qr-code";
  let { close }: { close: () => void } = $props();
  let releases = $state<HostRelease[]>([]);
  let version = $state("");
  let wifi = $state(false),
    ssid = $state(""),
    password = $state("");
  let security = $state("WPA");
  let loading = $state(true),
    error = $state(""),
    image = $state("");
  const release = $derived(releases.find((item) => item.version === version));
  const invalid = $derived(
    !wifi
      ? ""
      : !ssid.trim() || new TextEncoder().encode(ssid).length > 32
        ? "네트워크 이름을 1~32바이트로 입력하세요."
        : security === "WPA" &&
            !(
              /^[\x20-\x7e]{8,63}$/.test(password) ||
              /^[a-f\d]{64}$/i.test(password)
            )
          ? "WPA 비밀번호를 영문, 숫자, 기호로 8~63자 입력하세요."
          : "",
  );
  let generation = 0;
  async function load() {
    loading = true;
    error = "";
    try {
      releases = await api.hostReleases();
      version =
        (
          releases.find((item) => !/^0\.[0-4]\./.test(item.version)) ??
          releases[0]
        )?.version ?? "";
      if (!version) error = "QR 설치를 지원하는 공개 버전이 없습니다.";
    } catch (e) {
      error =
        "공개 버전을 가져오지 못했습니다. 인터넷 연결을 확인하세요. " +
        errorText(e);
    } finally {
      loading = false;
    }
  }
  onMount(() => {
    void load();
  });
  $effect(() => {
    const current = ++generation;
    image = "";
    if (!release || invalid) return;
    error = "";
    const data: Record<string, string> = {
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME":
        "com.fainthit.remix/.RemixDeviceAdminReceiver",
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION":
        release.url,
      "android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM":
        release.checksum,
    };
    if (wifi) {
      data["android.app.extra.PROVISIONING_WIFI_SSID"] = ssid;
      data["android.app.extra.PROVISIONING_WIFI_SECURITY_TYPE"] = security;
      if (security === "WPA")
        data["android.app.extra.PROVISIONING_WIFI_PASSWORD"] = password;
    }
    const timer = setTimeout(async () => {
      try {
        const { toDataURL } = await import("qrcode");
        const src = await toDataURL(JSON.stringify(data), {
          errorCorrectionLevel: "M",
          margin: 4,
          scale: 8,
        });
        if (current === generation) image = src;
      } catch {
        if (current === generation)
          error = "QR을 만들지 못했습니다. 설치 정보를 확인하세요.";
      }
    }, 180);
    return () => clearTimeout(timer);
  });
</script>

<section class="setup">
  <div class="options stack">
    <div>
      <h2>새 기기에 Host 설치</h2>
      <p class="sub">
        초기화한 전용 기기의 첫 환영 화면에서 같은 곳을 6번 누르고 QR을
        스캔하세요.
      </p>
    </div>
    {#if releases.length}
      <label class="field"
        >Host 버전
        <select bind:value={version}>
          {#each releases as item}<option value={item.version}
              >remixApp {item.version}</option
            >{/each}
        </select>
      </label>
      <div>
        <label class="check"
          ><input
            type="checkbox"
            bind:checked={wifi}
            onchange={() => {
              password = "";
              ssid = "";
            }}
          /> Wi-Fi 정보 포함</label
        >
        {#if wifi}
          <div class="inputs">
            <label class="field"
              >네트워크 이름<input
                bind:value={ssid}
                autocomplete="off"
              /></label
            >
            <label class="field"
              >보안<select
                bind:value={security}
                onchange={() => (password = "")}
                ><option value="WPA">WPA / WPA2</option><option value="NONE"
                  >개방형</option
                ></select
              ></label
            >
          </div>
          {#if security === "WPA"}
            <label class="field"
              >Wi-Fi 비밀번호<input
                type="password"
                autocomplete="new-password"
                bind:value={password}
              /></label
            >
            <p class="small tone-warn">
              QR에 비밀번호가 포함됩니다. 사용 후 USB 탭으로 돌아가세요.
            </p>
          {/if}
        {/if}
      </div>
    {/if}
    <div>
      <button onclick={close}>USB에서 설치 결과 확인</button>
      <p class="small sub">
        USB 디버깅을 켜고 연결한 뒤 <strong>정보</strong>에서 Device Owner를
        확인하세요. 무선 관리는 <strong>기기 등록</strong>에서 설정하세요.
      </p>
    </div>
  </div>
  <div class="code">
    {#if version && /^0\.[0-4]\./.test(version)}
      <p class="tone-warn small">무선 제어는 Host 0.5.0부터 지원합니다.</p>
    {/if}
    {#if error}
      <p role="alert">{error}</p>
      <button onclick={load}>다시 시도</button>
    {:else if image}
      <img src={image} alt="Host {version} Device Owner 등록용 QR 코드" />
      <span>Host {version} · Device Owner</span>
    {:else}
      <QrCode size={42} />
      <p role="status">
        {loading ? "공개 버전 확인 중…" : invalid || "QR 생성 중…"}
      </p>
    {/if}
  </div>
</section>

<style>
  .setup {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(304px, 46%);
    gap: 28px;
    align-items: start;
  }
  .options {
    gap: 12px;
    padding-block: 2px;
  }
  .code {
    display: grid;
    justify-items: center;
    align-content: center;
    min-height: 310px;
    gap: 8px;
    text-align: center;
    color: var(--sub);
    overflow-wrap: anywhere;
  }
  img {
    width: 100%;
    max-width: min(400px, max(290px, calc(100dvh - 292px)));
    image-rendering: pixelated;
    border-radius: 4px;
  }
  .inputs {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 10px;
    margin: 8px 0;
  }
  p {
    margin-top: 7px;
    line-height: 1.55;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  @media (max-width: 820px) {
    .setup {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
