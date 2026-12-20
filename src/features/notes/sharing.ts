import { csrfToken } from '../auth/account'
import { record } from '../media/api'
import { request } from '../rooms/api'
import type { Note } from './api'

export interface Share {
  id:string; title:string; scope:string; target:string; author:string; created_at_ms:number; position_ms:number
  body?:string; media_title?:string; playback_resource_id?:string; source_room?:string
}
function isShare(v:unknown):v is Share {
  return record(v) && ['id','title','scope','target','author'].every(k=>typeof v[k]==='string')
    && ['body','media_title','playback_resource_id','source_room'].every(k=>v[k]===undefined || typeof v[k]==='string')
    && Number.isSafeInteger(v.created_at_ms) && Number.isSafeInteger(v.position_ms)
}
export async function shares(note:string,room:string,cursor:string,signal:AbortSignal){
  const path=note?'/me/notes/'+encodeURIComponent(note)+'/shares':'/me/note-shares'
  const v=await request(path+'?'+new URLSearchParams({room_id:room,cursor}),signal)
  if(!record(v) || !Array.isArray(v.items) || !v.items.every(isShare) || typeof v.next_cursor!=='string')throw new Error('无法读取分享列表')
  return {items:v.items,next:v.next_cursor}
}
export async function readShare(id:string,signal:AbortSignal){
  const v=await request('/note-shares/'+encodeURIComponent(id),signal)
  if(!isShare(v) || typeof v.body!=='string')throw new Error('分享已不可用')
  return v
}
export function sharedText(value:string){
  return value.replace(/https?:\/\/[^\s<>"）]+/gi,link=>/[?&](?:q-signature|q-sign-algorithm|x-cos-security-token|x-amz-signature|signature|token)=|\/invites?\/[^/?#]+/i.test(link)?'[受限链接已移除]':link)
}
export async function exportNotes(items:Pick<Note,'id'|'revision'>[],format:string,signal:AbortSignal){
  const response=await fetch('/api/v1/me/notes/export',{method:'POST',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
    headers:{'Content-Type':'application/json','X-CSRF-Token':await csrfToken(signal)},body:JSON.stringify({items,format})})
  if(!response.ok){
    const data:unknown=await response.json()
    throw new Error(record(data) && typeof data.message==='string'?data.message:'导出失败，请重试')
  }
  return response.blob()
}
