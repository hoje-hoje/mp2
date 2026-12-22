/* 저장소 (본선 1과 같은 방식)
 *  - MONGODB_URI 가 있으면 MongoDB(Atlas 무료)에 저장 → 서버가 잠들거나 다시 켜져도 이어짐
 *  - 없으면 data/state.json 파일에 저장 (내 컴퓨터에서 돌릴 때)
 * 상태 전체를 JSON 글자 하나로 저장하고, 판 번호(v)로 겹쳐 쓰기를 막는다:
 *   load() → { state, v } · save(state, v) → 그 사이 다른 요청이 먼저 저장했으면 false (다시 읽고 다시 해야 함)
 * 서버가 여러 개 떠도(Vercel) 신청이 서로 덮어쓰지 않는다.
 */
'use strict';
const fs = require('fs');
const path = require('path');

function fileStore(dir) {
  const file = path.join(dir, 'state.json');
  let cur = null; // { v, json }
  const read = () => { if (!cur) { try { cur = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { cur = { v: 0, json: null }; } } return cur; };
  return {
    kind: `파일 (${file})`,
    async load() { const c = read(); return { state: c.json ? JSON.parse(c.json) : null, v: c.v }; },
    async save(state, v) {
      if (read().v !== v) return false;
      cur = { v: v + 1, json: JSON.stringify(state) };
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(cur));
      fs.renameSync(file + '.tmp', file);
      return true;
    },
  };
}

function mongoStore(uri, dbName) {
  let colP = null, lastBackupDay = '';
  const col = () => {
    if (!colP) {
      const { MongoClient } = require('mongodb');
      const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5 });
      colP = client.connect().then(() => client.db(dbName).collection('state'));
      colP.catch(() => { colP = null; }); // 연결 실패 → 다음 요청 때 다시 시도
    }
    return colP;
  };
  return {
    kind: `MongoDB (${dbName}.state)`,
    async load() {
      const d = await (await col()).findOne({ _id: 'main' });
      return d ? { state: JSON.parse(d.json), v: d.v } : { state: null, v: 0 };
    },
    async save(state, v) {
      const c = await col(), json = JSON.stringify(state), savedAt = new Date();
      if (v === 0) { // 맨 처음 저장
        try { await c.insertOne({ _id: 'main', v: 1, json, savedAt }); } catch (e) { if (e && e.code === 11000) return false; throw e; }
      } else {
        const r = await c.updateOne({ _id: 'main', v }, { $set: { v: v + 1, json, savedAt } });
        if (r.matchedCount !== 1) return false;
      }
      // 하루 한 번 백업본 (한국 날짜 · 그날 첫 저장만 남김 → 실수로 지워도 되돌릴 수 있게)
      const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
      if (day !== lastBackupDay) {
        try { await c.updateOne({ _id: 'backup-' + day }, { $setOnInsert: { json, savedAt } }, { upsert: true }); lastBackupDay = day; } catch (e) { console.error('[백업] 실패', e.message); }
      }
      return true;
    },
  };
}

function makeStore(env) {
  if (env.MONGODB_URI) return mongoStore(env.MONGODB_URI, env.MONGODB_DB || 'mp2026_final2');
  if (env.VERCEL) return null; // Vercel 에는 파일을 못 쓴다 → MONGODB_URI 가 꼭 있어야 함
  return fileStore(env.DATA_DIR || path.join(__dirname, '..', 'data'));
}

module.exports = { fileStore, mongoStore, makeStore };
