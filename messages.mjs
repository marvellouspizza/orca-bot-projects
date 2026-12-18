import {createHash} from 'node:crypto'
import {lineage,mail,readOnly,sessionMetadata} from './metadata.mjs'

// The panel receives no bodies, payloads, mailbox handles, task specs or paths.
export function summary(subject){
  const text=String(subject||'').replace(/\s+/g,' ').trim().replace(/^(re: *)+/i,'')
  if(!text)return '无主题'
  if(/凭据|验证码|密钥|口令|密码|令牌|私钥|机密|授权码|token|passw(or)?d|secret|authorization|api[-_ ]?key|bearer|cookie|private key|sk-|gh[pousr]_|AKIA|[a-z][\w.-]*\s*=\s*\S/i.test(text))return '敏感主题已隐藏'
  const safe=text.replace(/(?:\w+:\/\/|www\.|[\w.-]+\.[a-z]{2,}\/|~?\/|[a-z]:\\)\S+|[\w.+-]+@[\w.-]+|(?:\d[ -]?){7,}|(?:\d{1,3}\.){3}\d{1,3}|(?:orca_session_id|term|msg|run|ctx|task)[:_]\S+|[a-z0-9_+=-]{16,}|[a-f0-9]{7,}/gi,'〔隐藏〕')
  const chars=Array.from(safe)
  return chars.length>54?chars.slice(0,53).join('')+'…':safe
}

function worker(bot,id){
  const suffix=createHash('sha256').update(id).digest('hex').slice(0,5)
  return {id:bot.id,worker:true,label:bot.name+' / Worker '+suffix}
}

// Resolve both endpoints separately. A shared Run, name or thread is never
// enough to include a message. Unknown/foreign endpoints stay out of the feed.
export function addresses(bots,links,sessions,runs,dispatches){
  const owners=new Map(bots.filter(b=>b.workspace).map(b=>['folder:'+b.workspace,b]))
  const routes=new Map()
  const add=(key,value)=>{
    if(!key||!value)return
    if(routes.has(key)&&(routes.get(key)?.label!==value.label||routes.get(key)?.id!==value.id))routes.set(key,null)
    else routes.set(key,value)
  }
  for(const b of bots)if(b.chat)add('orca_session_id:'+b.chat,{id:b.id,label:b.name})
  const byChild=new Map(links.map(l=>[l.child,l]))
  for(const s of sessions){
    let key=s.workspace.startsWith('folder:')?s.workspace:'worktree:'+s.workspace
    const visited=new Set()
    while(byChild.has(key)&&!visited.has(key)){
      visited.add(key)
      const edge=byChild.get(key)
      if(!s.created||!edge.created||s.created<edge.created)break
      key=edge.parent
    }
    const b=owners.get(key)
    if(b)add('orca_session_id:'+s.id,visited.size?worker(b,s.id):{id:b.id,label:b.name})
  }
  // A dispatch can itself create a worker. Resolve parents before children.
  for(const d of dispatches){
    const parent=routes.get(d.parent?'dispatch:'+d.parent:'orca_session_id:'+d.creator)
    if(!parent||!d.session)continue
    const b=bots.find(b=>b.id===parent.id)
    const agent=worker(b,d.session)
    add('dispatch:'+d.id,agent)
    add(d.handle,agent)
    add('orca_session_id:'+d.session,agent)
  }
  for(const r of runs)add('run:'+r.id,routes.get('orca_session_id:'+r.session))
  return routes
}

const types=new Map([['question','提问'],['handoff','交接'],['status','进展'],['worker_done','回报'],['escalation','求助'],['dispatch','派发'],['merge_ready','待合并']])
export function feedRows(messages,routes){
  const rows=new Map(),answered=new Set()
  for(const m of messages){
    const from=routes.get(m.sender),to=routes.get(m.recipient)
    if(!from||!to||!m.id||rows.has(m.id)||!types.has(m.type))continue
    if(from.id===to.id&&!from.worker&&!to.worker)continue
    if((m.fromBot&&m.fromBot!==from.id)||(m.toBot&&m.toBot!==to.id))continue
    const at=Date.parse(m.created)
    if(!Number.isFinite(at))continue
    const reply=!!m.reply&&m.reply!==m.id&&!m.rejected
    if(reply)answered.add(m.reply)
    rows.set(m.id,{at,from:from.label,to:to.label,crossBot:!from.worker&&!to.worker,kind:reply?'回复':types.get(m.type),
      text:summary(m.subject),status:m.rejected?'未受理':Number.isFinite(Date.parse(m.delivered))?'已传递':'已记录'})
  }
  for(const id of answered)if(rows.has(id))rows.get(id).status='有回复'
  return [...rows.values()].sort((a,b)=>b.at-a.at)
}

export function projectFeed(bots){
  const links=lineage()
  const sessions=sessionMetadata([...bots.map(b=>'folder:'+b.workspace),...links.map(l=>l.child.replace(/^worktree:/,''))])
  return readOnly(mail,db=>{
    const runs=db.prepare('SELECT id, coordinator_orca_session_id AS session FROM runs').all()
    const dispatches=db.prepare("SELECT id, creator_dispatch_id AS parent, creator_orca_session_id AS creator, assignee_handle AS handle, assignee_orca_session_id AS session FROM dispatch_contexts WHERE json_extract(host_scope,'$.kind')='local' ORDER BY depth, created_at").all()
    const routes=addresses(bots,links,sessions,runs,dispatches)
    if(!routes.size)return {failure:'scope'}
    const keys=JSON.stringify([...routes.keys()].filter(k=>routes.get(k)))
    const messages=db.prepare(`WITH endpoints AS (SELECT value FROM json_each(?))
      SELECT m.id, m.type, m.from_handle AS sender, m.to_handle AS recipient,
        m.reply_to AS reply, m.created_at AS created, m.delivered_at AS delivered,
        m.subject, json_extract(m.payload,'$._orcaLifecycleRejection') IS NOT NULL AS rejected,
        b.from_bot_id AS fromBot,b.to_bot_id AS toBot
      FROM messages m LEFT JOIN bot_requests b ON m.id=b.message_id
      WHERE m.from_handle IN endpoints AND m.to_handle IN endpoints
      ORDER BY m.sequence DESC LIMIT 1001`).all(keys)
    return {rows:feedRows(messages.slice(0,1000),routes),limited:messages.length>1000}
  })
}
