export type Point = [number, number]
const round = (n: number) => Math.round(Math.min(1, Math.max(0,n))*10000)/10000
export const imagePoint = ([u,v]: Point): Point => [round(u),round(v)]

// Clip both ends of the sampled segment, including strokes crossing two black bars.
export function appendPenSegment(paths: number[][], from: Point, to: Point) {
  let start = 0
  let end = 1
  for (const axis of [0,1]) {
    const delta = to[axis] - from[axis]
    if (delta === 0) {
      if (from[axis] < 0 || from[axis] > 1) return
      continue
    }
    const a = -from[axis]/delta, b = (1-from[axis])/delta
    start = Math.max(start, Math.min(a,b))
    end = Math.min(end, Math.max(a,b))
    if (start > end) return
  }
  const at = (t: number) => imagePoint([from[0]+(to[0]-from[0])*t, from[1]+(to[1]-from[1])*t])
  if (from.some(v => v < 0 || v > 1)) paths.push(at(start))
  const path = paths[paths.length-1]
  const [x,y] = at(end)
  if (path.at(-2) !== x || path.at(-1) !== y) path.push(x,y)
}
export function annotationTimecode(ms: number) {
  if (!Number.isFinite(ms)) return '—'
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2,'0')).join(':')
    + '.' + String(ms % 1000).padStart(3,'0')
}
