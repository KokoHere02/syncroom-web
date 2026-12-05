import { ref, watchEffect } from 'vue'

export function useAnnotationViewport(getVideo: () => HTMLVideoElement | undefined, getHost: () => HTMLElement | undefined) {
  const box = ref({left:0,top:0,width:0,height:0})
  const time = ref(0)
  watchEffect(cleanup => {
    const video = getVideo()
    const host = getHost()
    const viewer = host?.parentElement
    box.value = {left:0,top:0,width:0,height:0}
    if (!video || !viewer) return
    function measure() {
      if (!video || !viewer || !video.videoWidth || !video.videoHeight) return
      const rect = video.getBoundingClientRect()
      const root = viewer.getBoundingClientRect()
      const scale = Math.min(rect.width/video.videoWidth,rect.height/video.videoHeight)
      const width = video.videoWidth*scale, height = video.videoHeight*scale
      box.value = {width,height,left:rect.left-root.left+(rect.width-width)/2,top:rect.top-root.top+(rect.height-height)/2+viewer.scrollTop}
    }
    function tick() { if (video) time.value = Math.round(video.currentTime*1000) }
    const observer = new ResizeObserver(measure)
    observer.observe(viewer)
    observer.observe(video)
    for (const name of ['loadedmetadata','resize']) video.addEventListener(name,measure)
    for (const name of ['timeupdate','seeked','loadeddata']) video.addEventListener(name,tick)
    document.addEventListener('fullscreenchange',measure)
    measure()
    tick()
    cleanup(() => {
      observer.disconnect()
      for (const name of ['loadedmetadata','resize']) video.removeEventListener(name,measure)
      for (const name of ['timeupdate','seeked','loadeddata']) video.removeEventListener(name,tick)
      document.removeEventListener('fullscreenchange',measure)
    })
  })
  return {box,time}
}
