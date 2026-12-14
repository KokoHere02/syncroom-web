<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import ReportsPanel from '../features/operations/ReportsPanel.vue'
import AppButton from '../components/ui/AppButton.vue'
import AccountSecurity from '../features/personal/AccountSecurity.vue'
import StudyList from '../features/personal/StudyList.vue'
import { usePreferences } from '../features/personal/preferences'
const route = useRoute()
const preferences = usePreferences()
const sections = [
  { path:'/me/rooms',title:'我的空间' },
  { path:'/me/history',title:'学习记录' }, { path:'/me/favorites',title:'我的收藏' },
  { path:'/me/reports',title:'我的举报' }, { path:'/me/preferences',title:'播放与提示' }, { path:'/me/security',title:'账号安全' },
]
const title = computed(()=>sections.find(s=>s.path===route.path)?.title)
if (route.name === 'preferences') preferences.refresh()
function volume(event:Event) {
  if (event.target instanceof HTMLInputElement) preferences.change({volume_percent:event.target.valueAsNumber})
}
</script>
<template>
  <main class="personal">
    <nav aria-label="个人空间"><RouterLink v-for="s in sections" :key="s.path" :to="s.path">{{ s.title }}</RouterLink></nav>
    <div class="personal-content"><h1>{{ title }}</h1>
      <AccountSecurity v-if="route.name==='account-security'"/>
      <section v-else-if="route.name==='preferences'" class="personal-form">
        <label>播放音量 · {{ preferences.settings.volume_percent }}%<input :value="preferences.settings.volume_percent" type="range" min="0" max="100" @input="volume"></label>
        <label class="toggle"><input type="checkbox" :checked="preferences.settings.show_annotations" @change="preferences.change({show_annotations:!preferences.settings.show_annotations})">显示画面批注</label>
        <label class="toggle"><input type="checkbox" :checked="preferences.settings.message_notifications" @change="preferences.change({message_notifications:!preferences.settings.message_notifications})">房间新消息提示</label>
        <p v-if="preferences.status" role="status">{{ preferences.status }}
          <AppButton v-if="!preferences.ready || preferences.status.startsWith('仅本次')" variant="plain" @click="preferences.retry">重试</AppButton></p>
      </section>
      <ReportsPanel v-else-if="route.name==='my-reports'"/>
      <StudyList v-else/>
    </div>
  </main>
</template>
