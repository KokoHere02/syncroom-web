import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { router } from './router'
import './styles/theme.css'
import './styles/buttons.css'
import './styles/personal.css'
import './features/operations/operations.css'
import './styles/admin.css'

createApp(App).use(createPinia()).use(router).mount('#app')
