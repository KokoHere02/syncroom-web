<script setup lang="ts">
import { RouterView } from 'vue-router'
import SiteHeader from './components/SiteHeader.vue'
</script>

<template>
  <SiteHeader />
  <RouterView v-slot="{ Component }">
    <Transition name="page" mode="out-in" appear>
      <component :is="Component" />
    </Transition>
  </RouterView>
</template>
