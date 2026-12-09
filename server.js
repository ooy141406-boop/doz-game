// بازی دوز آنلاین (Tic-Tac-Toe) - سرور ساده بدون نیاز به نصب هیچ پکیجی
// اجرا: node server.js
// بعد از اجرا روی http://localhost:3000 در دسترسه

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;

// --- وضعیت بازی‌ها در حافظه ---
// rooms: Map<roomId, { board, turn, players: {X: id|null, O: id|null}, winner, lastMoveAt, createdAt }>
const rooms = new Map();

const ROOM_TTL_MS = 1000 * 60 * 60 * 6; // ۶ ساعت بی‌استفاده بمونه پاک میشه

function cleanupRooms() {
  const now = Date.now();
  for (const [id, room] of rooms) {
    if (now - room.lastMoveAt > ROOM_TTL_MS) rooms.delete(id);
  }
}
setInterval(cleanupRooms, 1000 * 60 * 10);

function newId(len = 6) {
  return crypto.randomBytes(len).toString('hex').slice(0, len).toUpperCase();
}

function checkWinner(board) {
  const lines = [
    [0,1,2],[3,4,5],[6,7,8],
    [0,3,6],[1,4,7],[2,5,8],
    [0,4,8],[2,4,6],
  ];
  for (const [a,b,c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a,b,c] };
    }
  }
  if (board.every(cell => cell)) return { winner: 'draw', line: null };
  return null;
}

function createRoom() {
  const id = newId(5);
  rooms.set(id, {
    board: Array(9).fill(null),
    turn: 'X',
    players: { X: null, O: null },
    result: null, // { winner: 'X'|'O'|'draw', line }
    lastMoveAt: Date.now(),
    createdAt: Date.now(),
  });
  return id;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = '';
    req.on('data', c => { chunks += c; if (chunks.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(chunks ? JSON.parse(chunks) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  // --- API ---
  if (url.pathname === '/api/create' && req.method === 'POST') {
    const roomId = createRoom();
    return sendJson(res, 200, { roomId });
  }

  if (url.pathname === '/api/join' && req.method === 'POST') {
    try {
      const { roomId } = await readBody(req);
      const room = rooms.get((roomId || '').toUpperCase());
      if (!room) return sendJson(res, 404, { error: 'اتاق پیدا نشد' });

      let symbol = null;
      if (!room.players.X) symbol = 'X';
      else if (!room.players.O) symbol = 'O';
      else return sendJson(res, 400, { error: 'اتاق پره' });

      const playerId = newId(8);
      room.players[symbol] = playerId;
      room.lastMoveAt = Date.now();
      return sendJson(res, 200, { roomId: roomId.toUpperCase(), playerId, symbol });
    } catch (e) {
      return sendJson(res, 400, { error: 'درخواست نامعتبر' });
    }
  }

  if (url.pathname === '/api/state' && req.method === 'GET') {
    const roomId = (url.searchParams.get('roomId') || '').toUpperCase();
    const room = rooms.get(roomId);
    if (!room) return sendJson(res, 404, { error: 'اتاق پیدا نشد' });
    return sendJson(res, 200, {
      board: room.board,
      turn: room.turn,
      result: room.result,
      players: { X: !!room.players.X, O: !!room.players.O },
    });
  }

  if (url.pathname === '/api/move' && req.method === 'POST') {
    try {
      const { roomId, playerId, index } = await readBody(req);
      const room = rooms.get((roomId || '').toUpperCase());
      if (!room) return sendJson(res, 404, { error: 'اتاق پیدا نشد' });

      const symbol = room.players.X === playerId ? 'X' : room.players.O === playerId ? 'O' : null;
      if (!symbol) return sendJson(res, 403, { error: 'بازیکن نامعتبر' });
      if (room.result) return sendJson(res, 400, { error: 'بازی تموم شده' });
      if (room.turn !== symbol) return sendJson(res, 400, { error: 'نوبت تو نیست' });
      if (typeof index !== 'number' || index < 0 || index > 8 || room.board[index]) {
        return sendJson(res, 400, { error: 'حرکت نامعتبر' });
      }

      room.board[index] = symbol;
      const outcome = checkWinner(room.board);
      if (outcome) {
        room.result = outcome;
      } else {
        room.turn = symbol === 'X' ? 'O' : 'X';
      }
      room.lastMoveAt = Date.now();
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { error: 'درخواست نامعتبر' });
    }
  }

  if (url.pathname === '/api/reset' && req.method === 'POST') {
    try {
      const { roomId } = await readBody(req);
      const room = rooms.get((roomId || '').toUpperCase());
      if (!room) return sendJson(res, 404, { error: 'اتاق پیدا نشد' });
      room.board = Array(9).fill(null);
      room.turn = 'X';
      room.result = null;
      room.lastMoveAt = Date.now();
      return sendJson(res, 200, { ok: true });
    } catch (e) {
      return sendJson(res, 400, { error: 'درخواست نامعتبر' });
    }
  }

  // --- فایل‌های استاتیک ---
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname;
  filePath = path.join(__dirname, 'public', filePath);
  if (!filePath.startsWith(path.join(__dirname, 'public'))) {
    res.writeHead(403); return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('یافت نشد');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`✅ سرور بازی دوز روشنه: http://localhost:${PORT}`);
  console.log('برای دسترسی از راه دور، راهنمای فایل README.md را ببین.');
});
