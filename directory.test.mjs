import test from 'node:test'
import assert from 'node:assert/strict'
import {directory} from './worker.mjs'
const a={id:'one',name:'Bot A',workspace:'aa',projectId:'project1',project:'甲',chat:'test'}
const b={...a,id:'two',workspace:'bb',name:'Bot B'}
const c={id:'three',name:'Bot C'}
test('按项目 ID 合并并把未绑定放在最后',()=>{
 const result=directory([c,a,b,{...a,projectId:'project2',id:'four'}],[])
 assert.deepEqual(result.map(g=>[g.id,g.bots.length]),[['project1',2],['project2',1],['',1]])
 assert.equal(result[2].name,'未绑定项目')
})
test('使用文件夹 ID 匹配运行与未读，排除远端同名工作区',()=>{
 const r=directory([a,b],[{id:'folder:aa',kind:'folder',status:{state:'working',unread:true}},{id:'bb',kind:'folder',hostId:'remote',status:{state:'working'}}])
 assert.deepEqual(r[0].bots.map(b=>[b.state,b.unread]),[['working',true],['unknown',false]])
})
test('绑定变化和项目被移除后仍可找到 Bot',()=>{
 const r=directory([{...a,projectId:'new',project:null},c],[])
 assert.match(r[0].name,/已移除/)
 assert.equal(r[1].bots[0].hasChat,false)
 assert.equal(r[0].bots[0].chat,undefined)
})

import {sessionRows} from './sessions.mjs'
const bot={chat:'main'}
const chats=[
 {id:'c1',title:'旧任务',lastActivityAt:9,lastSaid:'private'},
 {id:'c2',title:'运行任务',lastActivityAt:3,lastAsked:'private'},
 {id:'c3',title:'关闭的任务',closed:true},
 {id:'main',title:'Home',home:true}
]
test('主聊天置顶，按精确会话 ID 匹配多条支线，忽略关闭和不相关的会话',()=>{
 const items=sessionRows(bot,chats,[{sessionId:'orca_session_id:c2',state:'working'},{sessionId:'other',state:'working'},{sessionId:'main',state:'done'}])
 assert.deepEqual(items.map(c=>[c.title,c.state]),[['主聊天','done'],['运行任务','working'],['旧任务','idle']])
 assert.equal(JSON.stringify(items).includes('private'),false)
})
test('多个同时运行的会话不合并，结束后不再标为运行中',()=>{
 const items=sessionRows(bot,chats,['main','c1','c2'].map(sessionId=>({sessionId,state:'working'})))
 assert.equal(items.filter(c=>c.state==='working').length,3)
 assert.equal(sessionRows(bot,chats,[{sessionId:'c2',state:'done'}]).filter(c=>c.state==='working').length,0)
})
test('缺少状态不猜测，已暂停的会话可区分',()=>{
 assert.equal(sessionRows(bot,[],[])[0].state,'idle')
 assert.equal(sessionRows(bot,chats,[{sessionId:'c1',state:'waiting'}])[1].state,'waiting')
})

import {groupWindows,attachWindows} from './sessions.mjs'
test('工作中的四个子工作区独立计数，排除协调者、重复、远端、已结束和无关工作区',()=>{
 const links=['a','b','c','d','e','f'].map(id=>({instance:id,child:'worktree:'+id,parent:'folder:fixture'}))
 const ws=['a','b','c','d','a','e','f','other'].map(id=>({id:'identity:wt2:local:'+id,kind:'worktree',hostId:id==='e'?'remote':'local',status:{state:id==='f'?'done':'working'}}))
 ws.push({kind:'folder',id:'folder:fixture',status:{state:'working'}})
 const groups=groupWindows(ws,links)
 const owner={sessions:[]}
 attachWindows(owner,groups.get('fixture'))
 assert.deepEqual([...groups.keys()],['fixture'])
 assert.equal(owner.workerCount,4)
 assert.equal(owner.windowCount,5)
})

test('会话分开计数，嵌套窗口跟随原派发会话，手动和已关闭会话的窗口单列',()=>{
 const links=['a','b','c','d','e','f'].map((id,i)=>({instance:id,child:'worktree:'+id,
  parent:i===2?'worktree:a':i===5?'worktree:f':'folder:fixture',
  creator:['orca_session_id:main','chat:orca_session_id:side','other',null,'orca_session_id:closed'][i]}))
 const ws=links.map(({instance:name},i)=>({id:'identity:wt2:local:'+name,name,kind:'worktree',status:{state:i===0?'done':i===2?'permission':'working'}}))
 const b={sessions:[{id:'main'},{id:'side'}]}
 attachWindows(b,groupWindows(ws,links).get('fixture'))
 assert.deepEqual(b.sessions.map(c=>c.windows.map(w=>w.name)),[['c','a'],['b']])
 assert.deepEqual(b.windows.map(w=>w.name),['d','e'])
 assert.equal(b.windowCount,5)
 assert.equal(b.workerCount,3)
})

test('同名窗口按各自的唯一标识跳转，包含空闲和运行中的窗口',()=>{
 const links=['a','b'].map(instance=>({instance,child:'worktree:'+instance,parent:'folder:fixture',creator:'orca_session_id:main'}))
 const ws=links.map(({instance},i)=>({id:'identity:wt2:local:'+instance,name:'同名',kind:'worktree',status:{state:i?'working':'inactive'}}))
 const b={sessions:[{id:'main'}]}
 attachWindows(b,groupWindows(ws,links).get('fixture'))
 assert.deepEqual(b.sessions[0].windows.map(w=>w.id),[ws[1].id,ws[0].id])
})
