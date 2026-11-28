// Optional "smart mode": when the offline parser can't understand a sentence, ask any
// OpenAI-compatible model to turn it into JSON. Entirely optional — with no key set the
// app runs fully offline and the UI shows "AI key not set".
const BASE = (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
const RAW_KEY = (process.env.LLM_API_KEY || '').trim();
const KEY = /^(your-key-here|changeme|xxx+)?$/i.test(RAW_KEY) ? '' : RAW_KEY; // placeholder = not set
const MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

const PROMPT = `You convert a shopkeeper's spoken ledger command (Hindi, Hinglish or English) to JSON.
Return ONLY JSON: {"intent": "credit"|"payment"|"query"|"summary"|"undo"|"unknown", "name": string|null, "amount": number|null, "note": string}
credit = shopkeeper gave goods/money on udhaar to the customer. payment = customer paid money back.
Write the customer name in Latin letters.`;

function enabled() { return Boolean(KEY); }

async function parseWithLLM(text) {
  if (!KEY) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}` },
      body: JSON.stringify({
        model: MODEL, temperature: 0,
        messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }],
      }),
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const raw = data.choices?.[0]?.message?.content || '';
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    const allowed = ['credit', 'payment', 'query', 'summary', 'undo', 'unknown'];
    if (!allowed.includes(json.intent)) return null;
    return { intent: json.intent, name: json.name || null, amount: Number(json.amount) || null, note: json.note || '', via: 'ai' };
  } catch (e) {
    console.warn('LLM fallback failed, staying offline:', e.message);
    return null; // never break the app because the AI service is down or costly
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { enabled, parseWithLLM, MODEL };
