// Voice Khata — HTTP server (zero dependencies, Node 18+).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseCommand } = require('./parser');
const store = require('./store');
const llm = require('./llm');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const rs = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

// Every reply comes in Hindi (spoken aloud) and Hinglish/English (shown on screen).
const say = {
  credit: (c, amt, bal, isNew, note) => ({
    hi: `${isNew ? 'नया खाता बना। ' : ''}${c} के खाते में ${rs(amt)} उधार लिख दिया${note ? ' (' + note + ')' : ''}। अब कुल बाकी ${rs(bal)}।`,
    en: `${isNew ? 'New khata opened. ' : ''}Wrote ${rs(amt)} udhaar for ${c}${note ? ' (' + note + ')' : ''}. Total due now ${rs(bal)}.`,
  }),
  payment: (c, amt, bal) => ({
    hi: `${c} से ${rs(amt)} जमा हुए। ${bal > 0 ? 'अब बाकी ' + rs(bal) + '।' : bal < 0 ? 'आपको ' + rs(-bal) + ' लौटाने हैं।' : 'हिसाब साफ़ हो गया!'}`,
    en: `Received ${rs(amt)} from ${c}. ${bal > 0 ? 'Still due ' + rs(bal) + '.' : bal < 0 ? 'You owe them ' + rs(-bal) + '.' : 'Account settled!'}`,
  }),
  query: (c, bal) => ({
    hi: bal > 0 ? `${c} पर ${rs(bal)} बाकी है।` : bal < 0 ? `${c} का ${rs(-bal)} एडवांस जमा है।` : `${c} का हिसाब साफ़ है।`,
    en: bal > 0 ? `${c} owes ${rs(bal)}.` : bal < 0 ? `${c} has ${rs(-bal)} advance.` : `${c}'s account is clear.`,
  }),
  summary: (s) => {
    const top = s.customers.find((c) => c.balance > 0);
    return {
      hi: `कुल ${s.dueCount} ग्राहकों पर ${rs(s.totalDue)} बाकी है।${top ? ` सबसे ज़्यादा ${top.name} पर, ${rs(top.balance)}।` : ''} आज ${rs(s.todayCollected)} वसूल हुए।`,
      en: `${rs(s.totalDue)} due from ${s.dueCount} customers.${top ? ` Highest: ${top.name}, ${rs(top.balance)}.` : ''} Collected today: ${rs(s.todayCollected)}.`,
    };
  },
  undone: (r) => ({
    hi: `पिछली एंट्री हटा दी: ${r.customer ? r.customer.name : ''} ${rs(r.txn.amount)} ${r.txn.type === 'credit' ? 'उधार' : 'जमा'}।`,
    en: `Removed last entry: ${r.customer ? r.customer.name : ''} ${rs(r.txn.amount)} ${r.txn.type === 'credit' ? 'udhaar' : 'payment'}.`,
  }),
  nothingToUndo: () => ({ hi: 'हटाने के लिए कोई नई एंट्री नहीं है।', en: 'No new entry to undo.' }),
  notFound: (n) => ({ hi: `${n} नाम का कोई खाता नहीं मिला।`, en: `No khata found for ${n}.` }),
  needAmount: (n) => ({ hi: `${n} के लिए कितने रुपये? फिर से बोलिए।`, en: `How much for ${n}? Please say it again with the amount.` }),
  needName: (a) => ({ hi: `${rs(a)} किसके खाते में? नाम के साथ बोलिए।`, en: `Whose khata is ${rs(a)} for? Please say the name.` }),
  unknown: () => ({ hi: 'माफ़ कीजिए, समझ नहीं आया। ऐसे बोलिए: "रमेश को 200 उधार"', en: 'Sorry, didn\'t get that. Try: "Ramesh ko 200 udhaar"' }),
};

async function runCommand(text) {
  let p = parseCommand(text);
  let via = 'offline';
  if (['unknown', 'need_name'].includes(p.intent) && llm.enabled()) {
    const ai = await llm.parseWithLLM(text);
    if (ai && ai.intent !== 'unknown') { p = { ...p, ...ai }; via = 'ai'; }
  }
  const out = { intent: p.intent, name: p.name, amount: p.amount, note: p.note || '', via, customerId: null };
  switch (p.intent) {
    case 'credit':
    case 'payment': {
      if (!p.name) { out.reply = say.needName(p.amount); break; }
      if (!p.amount) { out.reply = say.needAmount(p.name); break; }
      const r = store.addTxn({ name: p.name, type: p.intent, amount: p.amount, note: p.note || '', text });
      out.customerId = r.customer.id; out.name = r.customer.name; out.txnId = r.txn.id;
      out.reply = p.intent === 'credit'
        ? say.credit(r.customer.name, p.amount, r.balance, r.created, p.note)
        : say.payment(r.customer.name, p.amount, r.balance);
      break;
    }
    case 'query': {
      const c = store.findCustomer(p.name);
      if (!c) { out.reply = say.notFound(p.name); break; }
      out.customerId = c.id; out.name = c.name;
      out.reply = say.query(c.name, store.balanceOf(c.id));
      break;
    }
    case 'summary': out.reply = say.summary(store.summary()); break;
    case 'undo': {
      const r = store.undoLast();
      out.reply = r ? say.undone(r) : say.nothingToUndo();
      break;
    }
    case 'need_amount': out.reply = say.needAmount(p.name); break;
    case 'need_name': out.reply = say.needName(p.amount); break;
    default: out.reply = say.unknown();
  }
  return out;
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const file = path.normalize(path.join(PUBLIC, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) {
      // single-page app: unknown paths fall back to the main screen
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        res.writeHead(e2 ? 404 : 200, { 'content-type': TYPES['.html'] });
        res.end(e2 ? 'Not found' : html);
      });
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const { method } = req;
    const url = req.url.split('?')[0];
    if (url === '/health') return send(res, 200, { ok: true });
    if (url === '/api/state' && method === 'GET') {
      return send(res, 200, { ...store.summary(), ai: { enabled: llm.enabled(), model: llm.enabled() ? llm.MODEL : null } });
    }
    if (url === '/api/command' && method === 'POST') {
      const { text } = await readBody(req);
      if (!text || typeof text !== 'string') return send(res, 400, { error: 'text required' });
      const result = await runCommand(text.slice(0, 300));
      return send(res, 200, { result, state: store.summary() });
    }
    if (url === '/api/undo' && method === 'POST') {
      const r = store.undoLast();
      return send(res, 200, { result: { intent: 'undo', reply: r ? say.undone(r) : say.nothingToUndo() }, state: store.summary() });
    }
    if (url === '/api/reset' && method === 'POST') { store.reset(); return send(res, 200, { state: store.summary() }); }
    const m = url.match(/^\/api\/customers\/([a-f0-9]+)(\/phone)?$/);
    if (m && method === 'GET' && !m[2]) {
      const c = store.customerDetail(m[1]);
      return c ? send(res, 200, c) : send(res, 404, { error: 'not found' });
    }
    if (m && method === 'POST' && m[2]) {
      const { phone } = await readBody(req);
      const c = store.setPhone(m[1], phone);
      return c ? send(res, 200, c) : send(res, 404, { error: 'not found' });
    }
    if (url.startsWith('/api/')) return send(res, 404, { error: 'unknown endpoint' });
    return serveStatic(req, res);
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'server error' });
  }
});

store.load();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Voice Khata running on http://localhost:${PORT}`);
  console.log(llm.enabled() ? `AI fallback on (${llm.MODEL})` : 'AI fallback: key not set — running fully offline');
});

module.exports = { runCommand };
