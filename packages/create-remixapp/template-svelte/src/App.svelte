<script lang="ts">
  import { context } from "@remixapp/sdk/context";

  const { name, version } = context.project;
  let count = $state(0);
</script>

<main class="remix-template">
  <h1>{name}</h1>
  <p>{version}</p>
  <button type="button" onclick={() => (count += 1)}>Pressed {count}</button>
</main>

<style>
  h1 {
    margin: 0;
    font-size: 2rem;
  }

  p {
    margin: 0.5rem 0 2rem;
    opacity: 0.6;
  }

  button {
    padding: 1rem 2rem;
    font: inherit;
    color: #000000;
    background: #ffffff;
    border: 0;
    border-radius: 999px;
  }
</style>
