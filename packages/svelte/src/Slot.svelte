<script lang="ts">
  import type { Snippet } from 'svelte';

  let { box }: { box: { snippet: Snippet<[unknown]>; arg: unknown } } = $props();
</script>

{@render box.snippet(box.arg)}
