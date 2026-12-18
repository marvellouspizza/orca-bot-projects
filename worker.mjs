import { sessionRows, groupWindows, attachWindows } from './sessions.mjs'
import {profile,readOnly,lineage,taskTitles,sessionMetadata} from './metadata.mjs'
import {projectFeed} from './messages.mjs'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { lstat, mkdtemp, readFile, rm } from 'node:fs/promises'

const exec = promisify(execFile)
const home = homedir()
const botRoot = join(home,'.orca/bots')
const cli = process.env.ORCA_CLI_COMMAND || (process.resourcesPath && existsSync(join(process.resourcesPath,'bin/orca'))
  ? join(process.resourcesPath,'bin/orca') : '/Applications/Orca.app/Contents/Resources/bin/orca')

// Only these columns cross the database boundary. No chat text or credentials.
const query = `SELECT
 json_extract(b.value,'$.id') AS id, json_extract(b.value,'$.name') AS name,
 json_extract(b.value,'$.agent') AS agent, json_extract(b.value,'$.paused') AS paused,
 json_extract(b.value,'$.projectId') AS projectId, json_extract(p.value,'$.displayName') AS project,
 json_extract(b.value,'$.folder') AS folder, json_extract(b.value,'$.folderWorkspaceId') AS workspace,
 json_extract(b.value,'$.chatSessionId') AS chat, json_extract(b.value,'$.avatar') AS avatar
 FROM profile_state_documents AS d, json_each(d.payload) AS b
 LEFT JOIN json_each((SELECT payload FROM profile_state_documents WHERE domain='projects')) AS p
 ON json_extract(p.value,'$.id')=json_extract(b.value,'$.projectId')
 WHERE d.domain='bots' AND coalesce(json_extract(b.value,'$.hostId'),'local')='local'
 ORDER BY p.key, b.key;`

export function bindings() {
  return readOnly(profile,db=>{
    const rows=db.prepare(query).all()
    if(rows.some(b=>!b.id||!b.name))throw Object.assign(Error('Bot metadata'),{code:'BAD_FORMAT'})
    return rows
  })
}

function workerWindows(spaces,orca){
  const links=lineage()
  let tasks
  if(orca)try{tasks=taskTitles(links)}catch(e){logFailure(orca,'titles',e)}
  return groupWindows(spaces,links,tasks)
}

function logFailure(orca,stage,error) {
  // Do not log the query, file paths, bot names, or message text.
  const code=String(error?.code||error?.name||'unknown').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40)
  orca.log(stage+' '+code+(Number.isInteger(error?.errcode)?' '+error.errcode:''))
}
const images = new Map()
async function avatar(b) {
  if (!b.avatar?.startsWith('upload:') || !b.folder || /[/\\]/.test(b.folder) || /^\.+$/.test(b.folder)) return null
  const folder = join(botRoot,b.folder)
  const source = join(folder,'avatar.png')
  const info = await lstat(source)
  if (!info.isFile() || info.size>12*1024*1024 || !(await lstat(folder)).isDirectory()) return null
  const key = b.avatar+'-'+info.mtimeMs
  if (images.get(b.id)?.key===key) return images.get(b.id).src
  const temp = await mkdtemp(join(tmpdir(),'bot-projects-'))
  try {
    const out = join(temp,'thumb.png')
    await exec('/usr/bin/sips',['-Z','76',source,'--out',out],{timeout:3500})
    const png = await readFile(out)
    if (png.length>45000) return null
    const src = 'data:image/png;base64,'+png.toString('base64')
    images.set(b.id,{key,src})
    return src
  } finally { await rm(temp,{recursive:true,force:true}) }
}

export function directory(rows,spaces) {
  const states = new Map()
  for (const w of spaces) {
    if(w.kind==='folder' && (!w.hostId || w.hostId==='local')) states.set(w.id.replace(/^folder:/,''),w.status)
  }
  const map = new Map()
  for(const b of rows) {
    const id = b.projectId || ''
    if(!map.has(id)) map.set(id,{id,name:id ? (b.project || '已移除的项目 · '+id) : '未绑定项目',bots:[]})
    const s = states.get(b.workspace)
    map.get(id).bots.push({id:b.id,name:b.name,agent:b.agent || '',paused:!!b.paused,
      state:s?.state || 'unknown',unread:!!s?.unread,hasChat:!!b.chat})
  }
  return [...map.values()].sort((a,b)=>Number(!a.id)-Number(!b.id))
}

// Keep the chat index in memory. Discard CLI previews at the boundary.
async function listChats(bot){
  if(!bot.name||bot.name.startsWith('-'))throw Error('Invalid bot')
  const {stdout}=await exec(cli,['bot','chats','--bot',bot.name,'--environment','local','--json'],{timeout:2800,maxBuffer:4194304})
  const payload=JSON.parse(stdout)
  if(!payload.ok||!Array.isArray(payload.result?.chats))throw Error('Missing index')
  return payload.result.chats.map(({id,title,home,closed,lastActivityAt})=>({id,title,home,closed,lastActivityAt}))
}

// The host may omit chat session IDs. Scope the local lookup to this Bot's
// folder and keep only the Orca session ID and state.
async function folderAgents(workspace){
  if(!/^[a-f0-9-]{36}$/i.test(workspace))return []
  const {stdout}=await exec(cli,['agent','list','--worktree','folder:'+workspace,'--environment','local','--json'],{timeout:2400,maxBuffer:4194304})
  const data=JSON.parse(stdout)
  if(!data.ok||!Array.isArray(data.result?.agents))throw Error('No agents')
  return data.result.agents.filter(a=>a.kind==='chat'&&a.orcaSessionId).map(a=>({
    sessionId:a.orcaSessionId,state:a.state,stateStartedAt:a.updatedAt
  }))
}

export default function activate(orca) {
  const cache=new Map()
  async function attachSessions(bot,record,space,force,automatic){
    let agents=[]
    if(space){
      try {agents=(await orca.host.call('agents.list',{workspaceId:space.id})).agents}
      catch(e){logFailure(orca,'agents.list',e)}
    }
    if(bot.state==='working'||bot.state==='permission'||agents.some(a=>a.state==='working'&&!a.sessionId)){
      try {
        const live=await folderAgents(record.workspace)
        if(live.length)agents=live
      }catch(e){logFailure(orca,'agent-index',e)}
    }
    const fingerprint=JSON.stringify([record.chat,record.name,agents.map(a=>[a.sessionId,a.state])])
    let stored=cache.get(record.id)
    if(force||!stored||stored.key!==fingerprint||Date.now()-stored.time>(bot.state==='working'?30000:90000)){
      try {
        const chats=await listChats(record)
        stored={key:fingerprint,time:Date.now(),chats}
        cache.set(record.id,stored)
      }catch(e){logFailure(orca,'chats',e);bot.sessionsUnavailable=true}
    }
    const chats=stored?.chats||[]
    bot.sessions=sessionRows(record,chats.map(c=>({...c,manual:!automatic.has(c.id)})),agents)
    bot.runningCount=bot.sessions.filter(c=>c.state==='working').length
    if(bot.runningCount)bot.state='working'
    bot.at=Math.max(0,...bot.sessions.map(c=>c.at))
    if(bot.state==='working'&&!bot.runningCount)bot.sessionsUnresolved=true
  }
  orca.panels.handle('directory',async(input)=>{
    let rows
    try {rows=bindings()} catch(e) {
      logFailure(orca,'bindings',e)
      return {failure:e.errcode===5||e.errcode===6?'busy':'bindings'}
    }
    let ws
    try {ws=await orca.host.call('workspace.list',{includeStatus:true})}
    catch(e){logFailure(orca,'workspace.list',e)}

    const groups = directory(rows,ws?.workspaces || [])
    const bots = groups.flatMap(g=>g.bots)
    const byId = new Map(rows.map(b=>[b.id,b]))
    for (const id of images.keys()) if (!byId.has(id)) images.delete(id)
    const spaces=new Map((ws?.workspaces||[]).filter(w=>w.kind==='folder'&&(!w.hostId||w.hostId==='local')).map(w=>[w.id.replace(/^folder:/,''),w]))
    for(const id of cache.keys())if(!byId.has(id))cache.delete(id)
    const automatic=new Set()
    try{
      for(const s of sessionMetadata(rows.map(b=>'folder:'+b.workspace))){
        if(s.source===null)automatic.add(s.id)
      }
    }catch(e){logFailure(orca,'title-source',e)}
    for(let i=0;i<bots.length;i+=4){
      await Promise.all(bots.slice(i,i+4).map(b=>{
        const record=byId.get(b.id)
        return attachSessions(b,record,spaces.get(record.workspace),!!input?.force,automatic)
      }))
    }
    try {
      const workers=workerWindows(ws?.workspaces||[],orca)
      for(const b of bots) {
        attachWindows(b,workers.get(byId.get(b.id).workspace)||[])
      }
    }catch(e){logFailure(orca,'worker-counts',e)}
    let budget = Math.min(740000,940000-Buffer.byteLength(JSON.stringify(groups)))
    for(const b of bots) {
      if(budget < 60000) break
      const src = await avatar(byId.get(b.id)).catch(()=>null)
      if(src) { b.image = src; budget -= src.length }
    }
    const revision=createHash('sha256').update(JSON.stringify(groups)).digest('hex')
    return input?.revision===revision?{revision}:{revision,groups}
  })
  orca.panels.handle('messages',({projectId}={})=>{
    try{
      const bots=bindings().filter(b=>projectId&&b.projectId===projectId&&b.project)
      if(!bots.length)return {failure:'scope'}
      return projectFeed(bots)
    }catch(e){logFailure(orca,'messages',e);return {failure:'source'}}
  })
  orca.panels.handle('openWindow',async({id,windowId})=>{
    try {
      const bot=bindings().find(b=>b.id===id)
      if(!bot||typeof windowId!=='string'||!windowId.startsWith('identity:wt2:local:'))return {ok:false}
      // Use the exact local identity returned by Orca, never a display name.
      const {workspaces}=await orca.host.call('workspace.list',{})
      const target=workerWindows(workspaces).get(bot.workspace)?.find(w=>w.id===windowId)
      if(!target)return {ok:false,reason:'missing'}
      const {stdout}=await exec(cli,['worktree','activate','--environment','local','--worktree',target.id,'--json'],{timeout:8000})
      const reply=JSON.parse(stdout)
      return {ok:reply.ok===true&&reply.result?.activated===true}
    }catch(e){logFailure(orca,'open-window',e);return {ok:false}}
  })
  orca.panels.handle('openChat',async({id,session})=>{
    const rows = await bindings()
    const bot = rows.find(b=>b.id===id)
    if(!bot||bot.name.startsWith('-')||rows.filter(b=>b.name===bot.name).length!==1)return {ok:false}
    const target=session||bot.chat
    if(typeof target!=='string'||!/^[a-zA-Z0-9_][a-zA-Z0-9:_-]*$/.test(target))return {ok:false}
    try {
      if(target!==bot.chat){
        const chats=await listChats(bot)
        if(!chats.some(c=>!c.closed&&c.id===target))return {ok:false}
      }
      const {stdout}=await exec(cli,['bot','chats','open',target,'--bot',bot.name,'--focus','--environment','local','--json'],{timeout:10000})
      return {ok:JSON.parse(stdout).ok===true}
    } catch {return {ok:false}}
  })
}
