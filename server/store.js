// Voice Khata — ledger store. One JSON file, written atomically, so the prototype
// needs no database server. Balances are always recomputed from transactions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { nameKey } = require('./parser');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'khata.json');

let db = { customers: [], txns: [] };

function id() { return crypto.randomBytes(6).toString('hex'); }

function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(FILE)) {
    try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); return; }
    catch (e) { console.warn('khata.json unreadable, starting fresh:', e.message); }
  }
  db = { customers: [], txns: [] };
  if (process.env.SEED_DEMO !== 'false') seedDemo();
  save();
}

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, FILE);
}

function seedDemo() {
  const day = 24 * 3600 * 1000;
  const now = Date.now();
  const demo = [
    ['Ramesh', [['credit', 450, 'atta, daal', 6], ['payment', 200, '', 3], ['credit', 120, 'doodh', 1]]],
    ['Sunita', [['credit', 800, 'raashan', 9], ['payment', 300, '', 2]]],
    ['Sharma ji', [['credit', 1250, 'mahine ka saaman', 12]]],
    ['Pappu', [['credit', 60, 'chips', 0], ['payment', 60, '', 0]]],
  ];
  for (const [name, list] of demo) {
    const c = findOrCreate(name).customer;
    for (const [type, amount, note, ago] of list) {
      db.txns.push({ id: id(), customerId: c.id, type, amount, note, text: '(demo)', at: now - ago * day });
    }
  }
}

function findCustomer(name) {
  const key = nameKey(name);
  if (!key) return null;
  let hit = db.customers.find((c) => c.key === key);
  if (hit) return hit;
  // Tolerate small speech-recognition slips: "Ramesh" vs "Rames", first-name-only, etc.
  hit = db.customers.find((c) => c.key.split(' ')[0] === key.split(' ')[0] && key.length >= 3);
  if (hit) return hit;
  return db.customers.find((c) => key.length > 4 && editDistance(c.key, key) <= 1) || null;
}

function findOrCreate(name) {
  const existing = findCustomer(name);
  if (existing) return { customer: existing, created: false };
  const display = String(name).trim().split(/\s+/)
    .map((w) => (/^(ji|jee|bhai|didi)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
  const customer = { id: id(), name: display, key: nameKey(name), phone: '', createdAt: Date.now() };
  db.customers.push(customer);
  return { customer, created: true };
}

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function balanceOf(customerId) {
  return db.txns.filter((t) => t.customerId === customerId)
    .reduce((sum, t) => sum + (t.type === 'credit' ? t.amount : -t.amount), 0);
}

function addTxn({ name, type, amount, note = '', text = '' }) {
  const { customer, created } = findOrCreate(name);
  const txn = { id: id(), customerId: customer.id, type, amount, note, text, at: Date.now() };
  db.txns.push(txn);
  save();
  return { customer, created, txn, balance: balanceOf(customer.id) };
}

function undoLast() {
  const txn = db.txns.filter((t) => t.text !== '(demo)').sort((a, b) => b.at - a.at)[0];
  if (!txn) return null;
  db.txns = db.txns.filter((t) => t.id !== txn.id);
  const customer = db.customers.find((c) => c.id === txn.customerId);
  // drop a customer that was created only by the entry we just removed
  if (customer && !db.txns.some((t) => t.customerId === customer.id)) {
    db.customers = db.customers.filter((c) => c.id !== customer.id);
  }
  save();
  return { txn, customer, balance: customer ? balanceOf(customer.id) : 0 };
}

function setPhone(customerId, phone) {
  const c = db.customers.find((x) => x.id === customerId);
  if (!c) return null;
  c.phone = String(phone || '').replace(/[^\d+]/g, '').slice(0, 15);
  save();
  return c;
}

function summary() {
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const customers = db.customers.map((c) => {
    const txns = db.txns.filter((t) => t.customerId === c.id);
    return {
      id: c.id, name: c.name, phone: c.phone, balance: balanceOf(c.id),
      lastAt: Math.max(0, ...txns.map((t) => t.at)), count: txns.length,
    };
  }).sort((a, b) => b.balance - a.balance || b.lastAt - a.lastAt);
  const today = db.txns.filter((t) => t.at >= startOfDay.getTime());
  return {
    customers,
    totalDue: customers.reduce((s, c) => s + Math.max(0, c.balance), 0),
    dueCount: customers.filter((c) => c.balance > 0).length,
    todayCredit: today.filter((t) => t.type === 'credit').reduce((s, t) => s + t.amount, 0),
    todayCollected: today.filter((t) => t.type === 'payment').reduce((s, t) => s + t.amount, 0),
  };
}

function customerDetail(customerId) {
  const c = db.customers.find((x) => x.id === customerId);
  if (!c) return null;
  const txns = db.txns.filter((t) => t.customerId === c.id).sort((a, b) => b.at - a.at);
  return { ...c, balance: balanceOf(c.id), txns };
}

function reset() {
  db = { customers: [], txns: [] };
  seedDemo();
  save();
}

module.exports = { load, addTxn, undoLast, findCustomer, balanceOf, summary, customerDetail, setPhone, reset };
