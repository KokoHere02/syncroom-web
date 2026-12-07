<script setup lang="ts">
import { useRoute } from 'vue-router'
import CollectionView from '../features/operations/CollectionView.vue'
const route = useRoute()
</script>
<template><main class="ops-page"><RouterLink to="/library">返回片库</RouterLink><CollectionView :id="String(route.params.id)"/></main></template>
