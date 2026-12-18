import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

// Run the actual renderer and handlers without starting Orca's polling loop.
const html=readFileSync(new URL('./panel/index.html',import.meta.url),'utf8')
const script=html.split('<script>')[1].split('</script>')[0].replace(/\nstart\(\)\s*$/,'')
function element(tag){
  return {
    tag,dataset:{},children:[],value:'',attrs:{},
    append(...items){this.children.push(...items)},
    prepend(...items){this.children.unshift(...items)},
    replaceChildren(...items){this.children=items},
    setAttribute(key,value){this.attrs[key]=String(value)},
    closest(name){return name===tag?this:null},
    addEventListener(){}
  }
}
function panel(){
  const nodes=new Map(),events=new Map(),timers=new Set()
  function get(selector){
    if(!nodes.has(selector))nodes.set(selector,element(selector))
    return nodes.get(selector)
  }
  const document={
    querySelector:get,createElement:element,createElementNS:(_,tag)=>element(tag),
    addEventListener(name,fn){
      if(!events.has(name))events.set(name,[])
      events.get(name).push(fn)
    }
  }
  const bot={id:'b',name:'测试 Bot',sessions:[
    {id:'home',title:'主聊天',home:true},{id:'a',title:'近期'},
    {id:'b',title:'旧任务'},{id:'c',title:'旧笔记'}
  ]}
  const render=runInNewContext(script+`
    directory=[{id:'p',name:'项目',bots:[bot]}]
    function render(){regroup();draw()}
    render
  `,{document,window:element('window'),bot,
    setTimeout(fn){timers.add(fn);return fn},clearTimeout(fn){timers.delete(fn)}})
  render()
  function find(cls,node=get('#groups')){
    if(typeof node==='string')return []
    return [...(node.className?.split(' ').includes(cls)?[node]:[]),...node.children.flatMap(c=>find(cls,c))]
  }
  return {
    bot,render,one:cls=>find(cls)[0],
    chats:()=>find('chat').map(el=>el.dataset.key),
    search(value){get('#query').value=value;get('#query').oninput()},
    fire(name,target){for(const fn of events.get(name)||[])fn({target,pointerId:1,isPrimary:true,button:0})},
    flush(){for(const fn of [...timers]){timers.delete(fn);fn()}}
  }
}
const compact=['chatbhome','chatba']
test('精简态保留工作中和待确认的窗口，空闲窗口所在的历史会话可搜索',()=>{
  const p=panel()
  p.bot.sessions[2].windows=[{id:'w',name:'后台任务',state:'working'}]
  p.bot.sessions[3].windows=[{id:'old',name:'存档窗口',state:'inactive'}]
  for(const state of ['working','permission']){
    p.bot.sessions[2].windows[0].state=state
    p.render()
    assert.deepEqual(p.chats(),[...compact,'chatbb'])
    assert.equal(p.one('more').textContent,'另有 1 个会话')
  }
  p.search('存档窗口')
  assert.equal(p.chats().at(-1),'chatbc')
  assert.equal(p.one('more'),undefined)
  p.search('')
  assert.deepEqual(p.chats(),[...compact,'chatbb'])
})
test('历史会话可单独展开和收起，搜索不改变原来的历史展开状态',()=>{
  const p=panel()
  assert.deepEqual(p.chats(),compact)
  assert.equal(p.one('more').textContent,'另有 2 个会话')
  p.one('more').onclick()
  assert.equal(p.one('more').textContent,'收起不活跃会话')
  assert.equal(p.chats().length,4)
  p.search('旧任务')
  assert.deepEqual(p.chats(),[...compact,'chatbb'])
  p.one('twisty').onclick()
  p.search('')
  assert.equal(p.chats().length,4)
  p.one('more').onclick()
  assert.deepEqual(p.chats(),compact)
})
test('折叠 Bot 再打开恢复精简态，没有主聊天仍可查看历史',()=>{
  const p=panel()
  p.one('more').onclick()
  p.one('twisty').onclick()
  assert.deepEqual(p.chats(),[])
  p.one('twisty').onclick()
  assert.deepEqual(p.chats(),compact)
  p.bot.sessions.shift()
  p.render()
  p.one('twisty').onclick()
  p.one('twisty').onclick()
  assert.deepEqual(p.chats(),['chatba'])
  assert.equal(p.one('more').textContent,'另有 2 个会话')
})
test('手动折叠不受活跃会话切换、短暂消失和搜索影响',()=>{
  const p=panel()
  p.one('twisty').onclick()
  for(const id of ['a',null,'a','b']){
    for(const c of p.bot.sessions)c.state=c.id===id?'working':'idle'
    p.render()
    assert.equal(p.one('twisty').attrs['aria-expanded'],'false')
  }
  p.search('旧笔记')
  assert.deepEqual(p.chats(),['chatbhome','chatbb','chatbc'])
  p.search('')
  assert.deepEqual(p.chats(),[])
})
test('按下后刷新保留原按钮，点击后一次显示最新数据',()=>{
  const p=panel(),button=p.one('more')
  p.fire('pointerdown',button)
  p.bot.sessions.push({id:'d',title:'刚同步'})
  p.render()
  assert.equal(p.one('more'),button)
  p.fire('pointerup',button)
  p.render()
  assert.equal(p.one('more'),button)
  button.onclick()
  p.fire('click',button)
  p.flush()
  assert.equal(p.chats().at(-1),'chatbd')
  assert.equal(p.one('more').textContent,'收起不活跃会话')
})
test('取消、松开未点击或丢失松开事件后均恢复刷新',()=>{
  for(const end of ['pointercancel','pointerup',null]){
    const p=panel(),button=p.one('twisty')
    p.fire('pointerdown',button)
    p.bot.sessions.pop()
    p.render()
    assert.equal(p.one('twisty'),button)
    if(end)p.fire(end,button)
    p.flush()
    assert.equal(p.one('more').textContent,'另有 1 个会话')
  }
})
