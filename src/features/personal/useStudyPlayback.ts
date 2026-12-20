import { ref, watch, type Ref } from 'vue'
import { useAccountStore } from '../auth/account'
import { message } from '../media/api'
import { spaceRequest } from './api'

interface Context { playback_resource_id:string; room_id:string; source:string }
// One instance follows a playback visit across signed URL renewals.
export function useStudyPlayback(element:Ref<HTMLVideoElement | undefined>, context:()=>Context | undefined) {
  const account = useAccountStore()
  const feedback = ref('')

  watch([()=>account.user?.id,()=>context()?.playback_resource_id], ([actor],_,cleanup) => {
    const data = context()
    if (!actor || !data) return
    const id = crypto.randomUUID()
    let started: Promise<unknown> | undefined
    let seq = 0
    let active = false
    let last = 0
    function report(ms:number) {
      if (account.user?.id !== actor) return
      const order = ++seq
      started ??= spaceRequest('/me/history','POST',{ ...data,id }).catch(e => { started = undefined; throw e })
      void started.then(() => {
        if (account.user?.id === actor) return spaceRequest('/me/history/'+id,'PATCH',{seq:order,position_ms:ms})
      }).then(()=>{ if (order === seq) feedback.value = '' })
        .catch(e=>{ if (account.user?.id === actor && order === seq) feedback.value = '学习记录未保存：' + message(e) })
      last = Date.now()
    }
    const stop = watch(element,(video,_,off)=>{
      if (!video) return
      function save() {
        if (active && video && Number.isFinite(video.currentTime)) report(Math.max(0,Math.round(video.currentTime*1000)))
      }
      function playing() { active = true; save() }
      function tick() { if (!video?.paused && Date.now()-last>=15000) save() }

      video.addEventListener('playing',playing); video.addEventListener('timeupdate',tick); video.addEventListener('pause',save)
      window.addEventListener('pagehide',save)
      off(()=>{
        save(); active = false
        video.removeEventListener('playing',playing); video.removeEventListener('timeupdate',tick); video.removeEventListener('pause',save)
        window.removeEventListener('pagehide',save)
      })
    },{immediate:true})
    cleanup(stop)
  },{immediate:true})

  return feedback
}
