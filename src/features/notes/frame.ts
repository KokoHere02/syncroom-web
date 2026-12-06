function thumbnail(video: HTMLVideoElement) {
  if (video.readyState < 2 || !video.videoWidth) throw new Error('请等待画面加载')
  const scale = Math.min(1,320 / Math.max(video.videoWidth,video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(video.videoWidth * scale))
  canvas.height = Math.max(1,Math.round(video.videoHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法读取画面')
  context.drawImage(video,0,0,canvas.width,canvas.height)
  return canvas.toDataURL('image/jpeg',0.7).split(',')[1]!
}

export async function captureFrame(video: HTMLVideoElement, lifetime: AbortSignal) {
  if (video.readyState >= 2 && !video.seeking) {
    try { return thumbnail(video) }
    catch (cause) { if (!(cause instanceof DOMException && cause.name === 'SecurityError')) throw cause }
  }
  if (!video.currentSrc) throw new Error('请等待视频加载')
  const sample = document.createElement('video')
  const position = video.currentTime
  const signal = AbortSignal.any([lifetime,AbortSignal.timeout(15000)])
  function waitFor(event: string) {
    return new Promise<void>((resolve,reject) => {
      signal.throwIfAborted()
      const cleanup = () => {
        sample.removeEventListener(event,ready)
        sample.removeEventListener('error',failed)
        signal.removeEventListener('abort',failed)
      }
      const ready = () => { cleanup(); resolve() }
      const failed = () => { cleanup(); reject(new Error('片源未允许读取画面，或加载超时，可重新截图')) }
      sample.addEventListener(event,ready)
      sample.addEventListener('error',failed)
      signal.addEventListener('abort',failed)
    })
  }
  try {
    sample.crossOrigin = 'anonymous'
    sample.preload = 'auto'
    const loaded = waitFor('loadedmetadata')
    sample.src = video.currentSrc
    await loaded
    if (position !== sample.currentTime) {
      const sought = waitFor('seeked')
      sample.currentTime = position
      await sought
    }
    if (sample.readyState < 2) await waitFor('loadeddata')
    signal.throwIfAborted()
    return thumbnail(sample)
  } finally { sample.removeAttribute('src'); sample.load() }
}
