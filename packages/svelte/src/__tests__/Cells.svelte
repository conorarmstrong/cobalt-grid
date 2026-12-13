<script lang="ts">
  import CobaltGrid from '../CobaltGrid.svelte';
  import type { CobaltGridProps } from '../props.js';

  let props: CobaltGridProps = $props();
</script>

{#snippet status(p)}<b class="pill">{p.value}</b>{/snippet}
{#snippet more(p)}<i class="more">{p.row.data.name}</i>{/snippet}

<CobaltGrid {...props} cells={{ name: status }} detail={more} />
