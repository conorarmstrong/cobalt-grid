<script lang="ts">
  import CobaltGrid from '../CobaltGrid.svelte';
  import type { CobaltGridProps } from '../props.js';

  let { rows = $bindable(), ...rest }: CobaltGridProps = $props();
</script>

<CobaltGrid bind:rows {...rest} />
