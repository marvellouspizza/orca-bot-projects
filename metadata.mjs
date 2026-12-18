import {DatabaseSync} from 'node:sqlite'
import {homedir} from 'node:os'
import {join} from 'node:path'

const root=join(homedir(),'Library/Application Support/orca')
export const profile=join(root,'profiles/local-default/profile-state.db')
export const mail=join(root,'orchestration.db')
const sessions=join(root,'agent-session-domain.db')

export function readOnly(file,read){
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=350; BEGIN;')
    return read(db)
  }finally{db.close()}
}

export function lineage(){
  return readOnly(profile,db=>db.prepare(`SELECT
    json_extract(payload,'$.childInstanceId') AS instance,
    json_extract(payload,'$.childWorkspaceKey') AS child,
    json_extract(payload,'$.parentWorkspaceKey') AS parent,
    json_extract(payload,'$.createdByTerminalHandle') AS creator,
    json_extract(payload,'$.createdAt') AS created,
    json_extract(payload,'$.origin') AS origin,
    json_extract(payload,'$.taskId') AS task
    FROM profile_state_document_parts WHERE domain='workspaceLineageByChildKey'`).all())
}

export function taskTitles(links){
  const ids=links.map(l=>l.task).filter(Boolean)
  if(!ids.length)return new Map()
  return readOnly(mail,db=>new Map(db.prepare(`SELECT id, task_title AS title FROM tasks
    WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)).map(t=>[t.id,t.title])))
}

// Only identity, location and rename provenance. Never read the chat journal.
export function sessionMetadata(workspaces){
  return readOnly(sessions,db=>db.prepare(`SELECT session_id AS id,
    json_extract(record_json,'$.location.workspaceId') AS workspace,
    json_extract(record_json,'$.createdAt') AS created,
    json_extract(record_json,'$.conversationNameSource') AS source
    FROM agent_session_records WHERE json_extract(record_json,'$.location.executionHostId')='local'
    AND json_extract(record_json,'$.location.workspaceId') IN (SELECT value FROM json_each(?))`)
    .all(JSON.stringify(workspaces)))
}
