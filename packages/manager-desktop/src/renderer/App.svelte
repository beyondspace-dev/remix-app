<script lang="ts">
  import logo from "../../../../icon/icon.svg";
  import PanelsTopLeft from "@lucide/svelte/icons/panels-top-left";
  import Layers from "@lucide/svelte/icons/layers";
  import Send from "@lucide/svelte/icons/send";
  import History from "@lucide/svelte/icons/history";
  import LogIcon from "@lucide/svelte/icons/logs";
  import Cable from "@lucide/svelte/icons/cable";
  import Settings2 from "@lucide/svelte/icons/settings-2";
  import Radio from "@lucide/svelte/icons/radio";
  import Unplug from "@lucide/svelte/icons/unplug";
  import Plug from "@lucide/svelte/icons/plug";
  import UserRound from "@lucide/svelte/icons/user-round";
  import MapPin from "@lucide/svelte/icons/map-pin";
  import { BROKER, errorText } from "./lib/format";
  import { api, store, type View } from "./lib/store.svelte";
  import Adb from "./views/Adb.svelte";
  import Commands from "./views/Commands.svelte";
  import Dashboard from "./views/Dashboard.svelte";
  import DeviceDetail from "./views/DeviceDetail.svelte";
  import Groups from "./views/Groups.svelte";
  import Logs from "./views/Logs.svelte";
  import Reports from "./views/Reports.svelte";
  import Settings from "./views/Settings.svelte";
  const menus = [
    {
      title: "현장 운영",
      items: [
        ["dashboard", "기기 현황", PanelsTopLeft],
        ["groups", "테마 · 세션", Layers],
        ["commands", "명령 전송", Send],
      ],
    },
    {
      title: "기록",
      items: [
        ["reports", "명령 기록", History],
        ["logs", "실시간 로그", LogIcon],
      ],
    },
    {
      title: "관리",
      items: [
        ["adb", "ADB · 배포", Cable],
        ["settings", "설정", Settings2],
      ],
    },
  ] as const;
  const role = $derived(store.settings?.role ?? "viewer");
  const broker = $derived(BROKER[store.snapshot.broker.state]);
  const disconnected = $derived(store.snapshot.broker.state === "disconnected");
  const site = $derived(store.snapshot.siteId || store.settings?.broker.siteId);
  function count(id: View) {
    if (id === "dashboard") return store.snapshot.devices.length;
    if (id === "groups") return store.groups.filter((g) => g.assigned).length;
    if (id === "adb" && store.adb.devices.length)
      return store.adb.devices.length;
  }
  async function connect() {
    try {
      const result = disconnected
        ? await api.connect()
        : await api.disconnect();
      if (!result.ok)
        store.toast("bad", result.error ?? "연결 작업에 실패했습니다.");
    } catch (e) {
      store.toast("bad", errorText(e));
    }
  }
</script>

<div class="shell">
  <header class="mast">
    <div class="brand">
      <img src={logo} width="27" height="26" alt="" />
      RemixApp
    </div>
    <div class="site"><MapPin size={16} />{site || "사이트 미설정"}</div>
    <span class="spacer"></span>
    <div class="user">
      <UserRound size={16} />{role === "admin"
        ? "관리자"
        : role === "operator"
          ? "운영자"
          : "조회 전용"}
    </div>
  </header>
  <aside>
    <nav aria-label="주 메뉴">
      {#each menus as section}
        {#if section.title !== "관리" || role === "admin"}
          <section>
            <h2>{section.title}</h2>
            {#each section.items as [id, label, Icon]}
              {#if id !== "commands" || role !== "viewer"}
                <button
                  class="nav-item"
                  aria-current={store.view === id ? "page" : undefined}
                  onclick={() => (store.view = id)}
                >
                  <Icon size={18} />{label}<span class="spacer"
                  ></span>{#if count(id) !== undefined}<span class="total"
                      >{count(id)}</span
                    >{/if}
                </button>
              {/if}
            {/each}
          </section>
        {/if}
      {/each}
    </nav>
    <footer>
      <div class="row">
        <Radio size={17} class="tone-{broker.tone}" /><strong>MQTT</strong><span
          class="spacer"
        ></span><span class="small tone-{broker.tone}">{broker.label}</span>
      </div>
      {#if store.snapshot.broker.error}<div class="small tone-bad">
          {store.snapshot.broker.error}
        </div>{/if}
      <button onclick={connect}
        >{#if disconnected}<Plug size={15} />연결{:else}<Unplug size={15} />연결
          해제{/if}</button
      >
    </footer>
  </aside>
  <main>
    {#key store.view}
      {#if store.view === "dashboard"}<Dashboard
        />{:else if store.view === "groups"}<Groups
        />{:else if store.view === "commands"}<Commands
        />{:else if store.view === "reports"}<Reports
        />{:else if store.view === "logs"}<Logs
        />{:else if store.view === "adb"}<Adb />{:else}<Settings />{/if}
    {/key}
  </main>
  {#if store.selected}{#key store.selected.deviceId}<DeviceDetail
        device={store.selected}
      />{/key}{/if}
  <div class="toasts" role="status">
    {#each store.toasts as t (t.id)}<div class="notice tone-{t.tone}">
        {t.text}
      </div>{/each}
  </div>
</div>

<style>
  .shell {
    --rail: clamp(162px, 17vw, 202px);
    display: grid;
    grid-template-columns: var(--rail) minmax(0, 1fr);
    grid-template-rows: var(--titlebar) minmax(0, 1fr);
    height: 100dvh;
  }
  .mast {
    grid-column: 1/-1;
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--line);
    padding-right: calc(100vw - env(titlebar-area-width, 100vw) + 20px);
    user-select: none;
    -webkit-app-region: drag;
  }
  .brand,
  .site,
  .user {
    display: flex;
    align-items: center;
    gap: 9px;
  }
  .brand {
    width: var(--rail);
    font-size: 21px;
    letter-spacing: -0.8px;
    font-weight: 720;
    padding-left: 20px;
    gap: 10px;
  }
  .site,
  .user {
    font-size: 14px;
    font-weight: 520;
  }
  .site {
    padding-left: 32px;
    border-left: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
  .user {
    color: var(--sub);
  }
  aside {
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  nav {
    padding: 29px 12px;
  }
  nav section + section {
    margin-top: 32px;
  }
  nav h2 {
    font-size: 12px;
    color: var(--sub);
    font-weight: 550;
    margin: 0 12px 10px;
  }
  .nav-item {
    width: 100%;
    background: none;
    border: 0;
    min-height: 38px;
    gap: 12px;
    font-size: 15px;
    font-weight: 510;
    padding: 0 12px;
    margin-bottom: 3px;
  }
  .nav-item[aria-current] {
    background: var(--accent);
    color: var(--bg);
    font-weight: 680;
  }
  .total {
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
  footer {
    margin-top: auto;
    border-top: 1px solid var(--line);
    padding: 15px;
    display: grid;
    gap: 14px;
    overflow-wrap: anywhere;
  }
  main {
    min-width: 0;
    overflow: auto;
    padding: 28px 32px;
  }
  @media (max-height: 650px) {
    nav {
      padding: 9px;
    }
    nav section + section {
      margin-top: 10px;
    }
    nav h2 {
      margin-bottom: 3px;
    }
    .nav-item {
      min-height: 34px;
    }
    footer {
      padding: 10px;
      gap: 6px;
    }
  }
  .toasts {
    position: fixed;
    bottom: 18px;
    right: 20px;
    max-width: 420px;
    display: grid;
    gap: 6px;
    pointer-events: none;
  }
  @media (max-width: 1200px) {
    main {
      padding: 22px;
    }
    .site {
      padding-left: 22px;
    }
  }
  @media (max-height: 760px) {
    nav {
      padding-block: 15px;
    }
    nav section + section {
      margin-top: 16px;
    }
  }
</style>
