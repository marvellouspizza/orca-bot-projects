// Only explicit task metadata and recognizable forwarded titles are candidates.
// Keep the source title verbatim for the tooltip and search.
const milestone = /\bM\d+(?:\.\d+)*\b/gi
const forwarding = /^(?:请)?(?:直接)?把下面这段(?:话|内容)?(?:转)?发给\s*[^：:\n]{1,32}[：:\n]\s*>?\s*/u
const mention = /^@[^，,：:\n]{1,24}[，,：:]\s*/u
const clean = s=>s.replace(/^your owner's agent:\s*/i,'').replace(/\*\*/g,'').trim()

export function shortTitle(original, {manual=false, task='', generated=false}={}){
  if(manual)return original
  const base=clean(original)
  const forwarded=base.replace(forwarding,'').replace(mention,'')
  if(!generated&&!task&&forwarded===base&&!/^your owner's agent:/i.test(original)&&!/^M\d+(?:\.\d+)*\b/i.test(base))return original
  const text=clean(task||forwarded).replace(forwarding,'').replace(mention,'').replace(/\s+/g,' ')
  const codes=[...new Set((text.match(milestone)||[]).map(s=>s.toUpperCase()))]
  if(codes.length>1||!text||/^现在由这个新会话[.…。]*$/.test(text))return original
  const code=codes[0]
  const takeover=text.match(/^现在由这个新会话(?:独立)?接管\s*([^，。；：…]{1,28}?)\s*项目/)
  if(takeover&&!code)return takeover[1].trim()+' · 项目接管'
  let topic=text.replace(/^现在由这个新会话(?:独立)?(?:负责|执行|继续|处理|接管)\s*/,'')
  if(code){
    const [before,after]=topic.split(milestone)
    topic=after.replace(/^[\s｜|:：·—\-，、]+/,'')
    if(!topic.replace(/[.…。]/g,'') && /项目\s*$/.test(before))topic=before.replace(/项目\s*$/,'').trim()
  }
  topic=topic.replace(/^(?:请|继续|负责|完成|核验一下|执行|进行)\s*/,'')
    .split(/[。；，、｜|\n]/)[0].replace(/[.…。\s]+$/,'')
  if(!topic||/^(?:收到|谢谢|好的?|继续|开始|执行|任务|看看|如下|这个|那个|处理|现在|请|读取|接管)$/.test(topic)
    ||Array.from(topic).length<3||!/[a-zA-Z\p{Script=Han}]/u.test(topic))return original
  if(/^官方\s*lint(?:\s*(?:核验|验证|检查))?$/i.test(topic))topic='官方 lint 核验'
  const chars=Array.from(topic),limit=code?18:23
  const label=chars.length>limit?chars.slice(0,limit-1).join('').trimEnd()+'…':topic
  return code?code+' · '+label:label
}

export function nameWindow(w,edge,task){
  const original=w.name||w.branch||'未命名窗口'
  // Orca pins slug names at creation too. A renamed label differs from the
  // initial directory name even if it still looks like a machine-made slug.
  const slug=/^[a-z0-9]+(?:[.-][a-z0-9]+)*-[a-z]{1,12}\d{2,}$/i.test(original)
  const generated=!!(task && edge?.instance && edge.origin==='orchestration' &&
    slug && edge.child.endsWith('/'+original))
  const name=generated?shortTitle(original,{task,generated}):original
  return name===original?{name}:{name,original}
}
