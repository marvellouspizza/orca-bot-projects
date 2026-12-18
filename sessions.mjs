import {shortTitle,nameWindow} from './titles.mjs'

const cleanId = id => typeof id==='string'?id.replace(/^(chat:)?orca_session_id:/,''):''
const priority = {working:0,waiting:1,blocked:1,done:2}
export function sessionRows(bot,chats,agents) {
  const state=new Map()
  for(const a of agents){
    const id=cleanId(a.sessionId)
    if(!id)continue
    const old=state.get(id)
    if(!old || (priority[a.state]??3)<(priority[old.state]??3))state.set(id,a)
  }
  const byId=new Map()
  if(bot.chat)byId.set(bot.chat,{id:bot.chat,title:'主聊天',home:true,at:0})
  for(const c of chats){
    const id=cleanId(c.id)
    if(!id||c.closed)continue
    const home=id===bot.chat || !!c.home
    if(home&&bot.chat&&id!==bot.chat)continue
    const original=home?'主聊天':String(c.title||'支线聊天')
    const title=home?original:shortTitle(original,{manual:c.manual,task:c.task,generated:c.generated})
    byId.set(id,{id,home,title,...(title!==original?{original}:{}),at:Number(c.lastActivityAt)||0})
  }
  const items=Array.from(byId.values())
  for(const item of items){
    const a=state.get(item.id)
    item.state=a?.state||'idle'
    if(!item.at)item.at=Number(a?.stateStartedAt)||0
  }
  return items.sort((a,b)=>Number(b.home)-Number(a.home)||(priority[a.state]??3)-(priority[b.state]??3)||b.at-a.at)
}


// Follow the edge into the Bot folder to find the original dispatching chat.
// Keep manually linked windows separate if the creator is unknown.
export function groupWindows(workspaces,links,tasks=new Map()){
  const owners=new Map(links.map(r=>[r.child,r]))
  const instances=new Map(links.filter(l=>l.instance).map(l=>['identity:wt2:local:'+l.instance,l.child]))
  const groups=new Map(),seen=new Set()
  for(const w of workspaces){
    if(w.kind!=='worktree'||(w.hostId&&w.hostId!=='local'))continue
    const key=instances.get(w.id)||(w.id.startsWith('worktree:')?w.id:'worktree:'+w.id)
    if(seen.has(key))continue
    seen.add(key)
    const source=owners.get(key)
    let edge=source
    const path=new Set([key])
    while(edge?.parent?.startsWith('worktree:')&&!path.has(edge.parent)){
      path.add(edge.parent)
      edge=owners.get(edge.parent)
    }
    if(!edge?.parent?.startsWith('folder:'))continue
    const id=edge.parent.slice(7)
    if(!groups.has(id))groups.set(id,[])
    const label=nameWindow(w,source,tasks.get(source.task))
    groups.get(id).push({id:w.id,session:cleanId(edge.creator),...label,state:w.status?.state||'unknown'})
  }
  return groups
}

export function attachWindows(bot,windows){
  const chats=new Map(bot.sessions.map(c=>[c.id,c]))
  bot.workerCount=0
  bot.windowCount=windows.length
  const rank={permission:0,working:1}
  windows.sort((a,b)=>(rank[a.state]??2)-(rank[b.state]??2)||a.name.localeCompare(b.name))
  for(const {session,...window} of windows){
    const target=chats.get(session)||bot
    target.windows??=[]
    target.windows.push(window)
    if(window.state==='working')bot.workerCount++
  }
  if(bot.workerCount)bot.state='working'
}
