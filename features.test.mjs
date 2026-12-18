import test from 'node:test'
import assert from 'node:assert/strict'
import {sessionRows,groupWindows} from './sessions.mjs'
import {shortTitle} from './titles.mjs'
import {addresses,feedRows,summary} from './messages.mjs'

const forward='直接把下面这段发给 **示例助手**： > @示例助手，某项目 M10.7 官方 lint 核验。请继续'
test('只简化明确的任务，保留原始标题、手动名和主聊天',()=>{
  const rows=sessionRows({chat:'home'},[
    {id:'home',title:forward},{id:'a',title:forward},{id:'b',title:forward,manual:true}
  ],[])
  assert.deepEqual(rows.map(c=>c.title),['主聊天','M10.7 · 官方 lint 核验',forward])
  assert.equal(rows[1].original,forward)
  assert.equal(shortTitle('@示例助手，现在由这个新会话独立接管 示例 项目。读取…'),'示例 · 项目接管')
  for(const s of ['@示例助手，收到','@示例助手，继续 M10.7 和 M10.8','自己起的长名称 · 保持不变','直接把下面这段发给 示例助手']){
    assert.equal(shortTitle(s),s)
  }
})
test('嵌套窗口取本身任务，按原始派发会话归组，手动改名和未知任务保持原样',()=>{
  const slug='build-lint-qa01',name='人工名称'
  const links=[
    {instance:'p',child:'worktree:p',parent:'folder:bot',creator:'orca_session_id:s'},
    {instance:'c',child:'worktree:/repo/'+slug,parent:'worktree:p',task:'t',origin:'orchestration'}
  ]
  const window={kind:'worktree',name:slug,id:'identity:wt2:local:c'}
  const tasks=new Map([['t','M10.7 官方 lint 核验']])
  const [w]=groupWindows([window],links,tasks).get('bot')
  assert.deepEqual([w.name,w.original,w.session,w.id],['M10.7 · 官方 lint 核验',slug,'s',window.id])
  assert.equal(groupWindows([{...window,name}],links,tasks).get('bot')[0].name,name)
  assert.equal(groupWindows([window],links).get('bot')[0].name,slug)
})

const bots=[{id:'b1',name:'甲',workspace:'1',chat:'a'},{id:'b2',name:'乙',workspace:'2',chat:'b'}]
const routes=addresses(bots,[{child:'worktree:w',parent:'folder:1',created:8}],[
  {id:'old',workspace:'w',created:1},{id:'linked',workspace:'w',created:10},
  {id:'side',workspace:'folder:1'},{id:'other',workspace:'folder:3'}
],[{id:'r',session:'side'}],[
  {id:'x',session:'x1',creator:'side',handle:'worker-x'},
  {id:'y',session:'y1',parent:'x',handle:'worker-y'}
])
const question={id:'q',type:'question',sender:'run:r',recipient:'orca_session_id:b',created:'2000-01-01T01:01:02Z',subject:'方案确认',body:'不能外泄',read:1}
const answer={id:'a',type:'status',sender:question.recipient,recipient:'orca_session_id:side',created:'2000-01-01T02:01:02Z',subject:'Re: 方案确认',reply:'q',delivered:'2000-01-01T02:01:03Z'}
test('只依赖明确的回复标识，按时间排序，多次刷新去重，忽略已读字段',()=>{
  for(let i=0;i<2;i++){
    const rows=feedRows([question,question,answer,answer],routes)
    assert.deepEqual(rows.map(r=>[r.kind,r.from,r.to,r.status]),[['回复','乙','甲','已传递'],['提问','甲','乙','有回复']])
    assert.doesNotMatch(JSON.stringify(rows),/不能外泄|已读|已执行|orca_session_id/)
  }
  assert.equal(feedRows([question,{...answer,reply:null,thread_id:'q'}],routes)[1].status,'已记录')
  assert.equal(feedRows([question,{...answer,rejected:1}],routes)[1].status,'已记录')
})
test('项目隔离、同 Bot 自聊、未知地址、过期工作区、关联 Worker 和嵌套派发',()=>{
  for(const recipient of ['orca_session_id:old','orca_session_id:other','orca_session_id:a','dispatch:unknown']){
    assert.deepEqual(feedRows([{...question,recipient}],routes),[])
  }
  assert.deepEqual(feedRows([{...question,fromBot:'b2'}],routes),[])
  for(const recipient of ['dispatch:x','worker-y','orca_session_id:linked']){
    const row=feedRows([{...question,type:'handoff',recipient}],routes)[0]
    assert.equal(row.kind,'交接')
    assert.match(row.to,/甲 \/ Worker/)
  }
  assert.deepEqual(feedRows([],routes),[])
})
test('隐藏密钥、联系方式、路径和长标识，摘要按字符截断',()=>{
  for(const s of ['链接 https://example.org/path','/example/fixture','a@example.com','手机 00000000000','API_KEY = short','授权码 ABC','Bearer abc','ctx_deadbeef1234']){
    assert.match(summary(s),/隐藏/)
  }
  assert.equal(Array.from(summary('文'.repeat(70))).length,54)
})
