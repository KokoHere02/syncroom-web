<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppButton from '../../components/ui/AppButton.vue'
import { message } from '../../features/media/api'
import { rows, spaceRequest, str, num } from '../../features/operations/api'
import '../../styles/admin-aux.css'

interface CollectionSummary {
  id: string
  title: string
  description: string
  revision: number
  publicRevision: number
}

const router = useRouter()
const collections = ref<CollectionSummary[]>([])
const loading = ref(true)
const error = ref('')
const retry = ref(0)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await spaceRequest('/admin/collections', 'GET')
    collections.value = rows(data).map((item) => ({
      id: str(item, 'id'),
      title: str(item, 'title'),
      description: typeof item.description === 'string' ? item.description : '',
      revision: num(item, 'revision'),
      publicRevision: num(item, 'public_revision'),
    }))
  } catch (cause) {
    error.value = message(cause)
  } finally {
    loading.value = false
  }
}

function edit(id: string) {
  void router.push('/admin/catalog/collections/' + encodeURIComponent(id))
}

watch(retry, load, { immediate: true })
</script>

<template>
  <main class="ax-page">
    <header class="ax-head">
      <div class="ax-head-copy">
        <h1>合集编排</h1>
      </div>
      <div class="ax-toolbar">
        <AppButton variant="plain" :busy="loading" @click="retry++">刷新</AppButton>
        <AppButton @click="edit('new')">新建合集</AppButton>
      </div>
    </header>

    <section class="ax-panel">
      <div class="ax-panel-head">
        <h2>合集列表</h2>
        <span v-if="!loading && !error" class="collection-count">{{ collections.length }} 个</span>
      </div>
      <div v-if="loading && !collections.length" class="ax-state ax-state--center" role="status">正在读取合集…</div>
      <div v-else-if="error && !collections.length" class="ax-state ax-state--error" role="alert">
        <span>{{ error }}</span>
        <AppButton variant="plain" @click="retry++">重试</AppButton>
      </div>
      <div v-else-if="!collections.length" class="ax-state ax-state--center">
        <strong>暂无合集</strong>
        <span>新建合集后即可编排公开作品</span>
      </div>
      <ul v-else class="ax-list ax-stagger">
        <li v-for="(collection, index) in collections" :key="collection.id" :style="{ '--ax-index': index }">
          <article class="ax-row">
            <div class="ax-row-main">
              <span class="ax-row-icon" aria-hidden="true">集</span>
              <div class="ax-row-copy">
                <button type="button" class="ax-row-title collection-title" @click="edit(collection.id)">
                  {{ collection.title }}
                </button>
                <div class="ax-row-meta">
                  <span>修订 {{ collection.revision }}</span>
                  <span aria-hidden="true">·</span>
                  <code>{{ collection.id }}</code>
                </div>
                <p v-if="collection.description" class="collection-description">{{ collection.description }}</p>
              </div>
            </div>
            <div class="ax-row-actions">
              <span class="ax-pill" :class="collection.publicRevision > 0 ? 'ax-pill--green' : ''">
                {{ collection.publicRevision > 0 ? '已发布' : '草稿' }}
              </span>
              <AppButton variant="plain" @click="edit(collection.id)">编辑</AppButton>
            </div>
          </article>
        </li>
      </ul>
      <p v-if="error && collections.length" class="collection-error" role="alert">{{ error }}</p>
    </section>
  </main>
</template>

<style scoped>
.collection-count {
  color: var(--text-muted);
  font-size: 11.5px;
}

.collection-title {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
}

.collection-title:hover {
  color: var(--link);
}

.collection-description {
  margin: 2px 0 0;
  color: var(--text-muted);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.collection-error {
  margin: 10px 0 0;
  color: var(--error);
  font-size: 12px;
}
</style>
