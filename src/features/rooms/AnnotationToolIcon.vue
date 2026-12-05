<script setup lang="ts">
const paths = {
  view:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  select:'m5 3 13 9-7 1-3 7Z', pen:'m4 16 11-11a2 2 0 0 1 4 4L8 20l-5 1Z M13 7l4 4',
  line:'M4 20 20 4', arrow:'M4 19 19 4 M10 4h9v9', rect:'M3.5 5.5h17v13h-17Z',
  text:'M4 7V4h16v3 M12 4v16 M8 20h8', pointer:'M12 2v4m0 12v4M2 12h4m12 0h4 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  fold:'m6 9 6 6 6-6',
  layers:'m3 9 9-5 9 5-9 5Z M3 13l9 5 9-5 M3 17l9 5 9-5',
  list:'M5 4h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-8l-5 3v-3H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M8 9h8 M8 13h5',
  hidden:'M3 3l18 18 M10 5c5-1 9 3 12 7l-3 4 M15 18c-5 2-9-1-13-6l4-5',
}
defineProps<{name:keyof typeof paths}>()
</script>
<template><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]"/></svg></template>
<style scoped>svg {display:block;width:17px;height:17px;flex:none;}</style>
