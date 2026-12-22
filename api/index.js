// Vercel 서버 함수: POST /api → lib/api.js (내 컴퓨터·Render 에서는 server.js 가 같은 일을 한다)
module.exports = require('../lib/api').handle;
