<script lang="ts">
  import CobaltGrid from '../CobaltGrid.svelte';
  import type { CobaltGridProps } from '../props.js';

  let { swap, ...props }: CobaltGridProps & { swap: { cell: 'a' | 'b'; detail: boolean } } = $props();
</script>

{#snippet a(p)}<b class="pill">A {p.value}</b>{/snippet}
{#snippet b(p)}<b class="pill">B {p.value}</b>{/snippet}
{#snippet more(p)}<i class="more">{p.row.data.name}</i>{/snippet}

<CobaltGrid {...props} cells={{ name: swap.cell === 'a' ? a : b }} detail={swap.detail ? more : undefined} />
