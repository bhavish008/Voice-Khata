// Voice Khata — browser client. Speech-to-text and text-to-speech use the browser's
// built-in Web Speech API, so no API key is needed for the voice loop.
(() => {
  const $ = (id) => document.getElementById(id);
  const rs = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
  const LANGS = [
    { code: 'hi-IN', label: 'हिंदी' },
    { code: 'en-IN', label: 'English' },
  ];
  let langIdx = Number(localStorage.getItem('vk-lang') || 0) % LANGS.length;
  let speakOn = localStorage.getItem('vk-speak') !== 'off';
  let state = null;
  let openCustomer = null;

  // ---------- API ----------
  async function api(path, body) {
    const res = await fetch(path, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  // ---------- Rendering ----------
  function timeAgo(ts) {
    if (!ts) return '';
    const d = Math.floor((Date.now() - ts) / 86400000);
    if (d <= 0) return 'आज · today';
    if (d === 1) return 'कल · yesterday';
    return `${d} दिन पहले · ${d}d ago`;
  }

  function renderState(s, flashId) {
    state = s;
    $('totalDue').textContent = rs(s.totalDue);
    $('dueCount').textContent = s.dueCount;
    $('todayCollected').textContent = rs(s.todayCollected);
    if (s.ai) $('aiBadge').textContent = s.ai.enabled ? `AI fallback: on (${s.ai.model})` : 'AI fallback: key not set · offline parser';
    const q = $('search').value.trim().toLowerCase();
    const list = s.customers.filter((c) => !q || c.name.toLowerCase().includes(q));
    const ul = $('customers');
    ul.innerHTML = '';
    if (!list.length) { ul.innerHTML = '<li class="empty">कोई खाता नहीं · No khatas yet. Say “Ramesh ko 200 udhaar”.</li>'; return; }
    for (const c of list) {
      const li = document.createElement('li');
      li.dataset.id = c.id;
      li.innerHTML = `<div><div class="cust-name"></div><div class="cust-meta">${c.count} entries · ${timeAgo(c.lastAt)}</div></div>
        <div class="amt ${c.balance > 0 ? 'due' : 'clear'}">${c.balance > 0 ? rs(c.balance) : c.balance < 0 ? '+' + rs(-c.balance) : '✓ साफ़'}</div>`;
      li.querySelector('.cust-name').textContent = c.name;
      li.onclick = () => openSheet(c.id);
      if (c.id === flashId) { li.classList.add('flash'); setTimeout(() => li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50); }
      ul.appendChild(li);
    }
  }

  function showReply(result) {
    const box = $('reply');
    box.classList.remove('hidden');
    box.classList.toggle('warn', !['credit', 'payment', 'query', 'summary', 'undo'].includes(result.intent));
    $('replyHi').textContent = result.reply.hi;
    $('replyEn').textContent = result.reply.en;
    const label = { credit: 'उधार · credit', payment: 'जमा · payment', query: 'हिसाब · balance', summary: 'कुल · summary', undo: 'हटाया · undo' }[result.intent] || 'फिर से · retry';
    $('viaBadge').textContent = label + (result.via === 'ai' ? ' · via AI' : '');
    $('undoBtn').classList.toggle('hidden', !['credit', 'payment'].includes(result.intent));
    speak(LANGS[langIdx].code === 'hi-IN' ? result.reply.hi : result.reply.en);
  }

  // ---------- Commands ----------
  async function sendCommand(text) {
    text = text.trim();
    if (!text) return;
    $('transcript').textContent = '“' + text + '”';
    $('micBtn').classList.add('busy');
    try {
      const { result, state: s } = await api('/api/command', { text });
      showReply(result);
      renderState(s, result.customerId);
      if (openCustomer) openSheet(openCustomer, true);
    } catch (e) {
      showReply({ intent: 'error', reply: { hi: 'सर्वर से जुड़ नहीं पाए।', en: 'Could not reach the server.' } });
    } finally {
      $('micBtn').classList.remove('busy');
    }
  }

  // ---------- Speech output ----------
  function speak(text) {
    if (!speakOn || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const code = LANGS[langIdx].code;
    u.lang = code;
    const voice = speechSynthesis.getVoices().find((v) => v.lang === code) ||
      speechSynthesis.getVoices().find((v) => v.lang.startsWith(code.slice(0, 2)));
    if (voice) u.voice = voice;
    u.rate = 0.95;
    speechSynthesis.speak(u);
  }

  // ---------- Speech input ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let listening = false;

  function setStatus(t) { $('status').textContent = t; }

  function startListening() {
    if (!SR) {
      setStatus('इस ब्राउज़र में आवाज़ नहीं चलती — नीचे लिखें। (Use Chrome/Edge for voice, or type below.)');
      $('typeInput').focus();
      return;
    }
    if (!window.isSecureContext) {
      setStatus('Mic needs https or localhost. Type below meanwhile.');
      return;
    }
    if (listening) { rec.stop(); return; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    rec = new SR();
    rec.lang = LANGS[langIdx].code;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    rec.onstart = () => { listening = true; $('micBtn').classList.add('listening'); setStatus('सुन रहा हूँ… Listening'); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      $('transcript').textContent = finalText || interim;
    };
    rec.onerror = (e) => {
      const msg = { 'not-allowed': 'Mic permission denied — allow it in the browser.', 'no-speech': 'कुछ सुनाई नहीं दिया · Didn\'t hear anything.', network: 'Speech service unreachable — type below.' }[e.error];
      setStatus(msg || 'Mic error: ' + e.error);
    };
    rec.onend = () => {
      listening = false;
      $('micBtn').classList.remove('listening');
      if (finalText) { setStatus('टैप करें और बोलें · Tap and speak'); sendCommand(finalText); }
    };
    rec.start();
  }

  // ---------- Customer sheet ----------
  async function openSheet(id, refreshOnly) {
    const c = await api('/api/customers/' + id);
    openCustomer = id;
    $('sheetName').textContent = c.name;
    $('sheetBal').textContent = c.balance > 0 ? `बाकी ${rs(c.balance)}` : c.balance < 0 ? `एडवांस ${rs(-c.balance)}` : 'हिसाब साफ़ ✓';
    $('sheetBal').style.color = c.balance > 0 ? 'var(--red)' : 'var(--green)';
    $('phoneInput').value = c.phone || '';
    const msg = `नमस्ते ${c.name} जी, आपके खाते में ${rs(c.balance)} बाकी है। सुविधा अनुसार जमा कर दें। धन्यवाद! — Voice Khata`;
    const phone = (c.phone || '').replace(/[^\d]/g, '');
    $('waBtn').href = `https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(msg)}`;
    $('waBtn').style.display = c.balance > 0 ? '' : 'none';
    $('sayBalBtn').onclick = () => speak(LANGS[langIdx].code === 'hi-IN' ? `${c.name} पर ${rs(c.balance)} बाकी है।` : `${c.name} owes ${rs(c.balance)}.`);
    const ul = $('history');
    ul.innerHTML = '';
    for (const t of c.txns) {
      const li = document.createElement('li');
      const d = new Date(t.at);
      li.innerHTML = `<div><strong></strong><small></small></div><div class="amt ${t.type === 'credit' ? 'due' : 'clear'}">${t.type === 'credit' ? '+' : '−'}${rs(t.amount)}</div>`;
      li.querySelector('strong').textContent = (t.type === 'credit' ? 'उधार' : 'जमा') + (t.note ? ' · ' + t.note : '');
      li.querySelector('small').textContent = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + (t.text && t.text !== '(demo)' ? ' · “' + t.text + '”' : '');
      ul.appendChild(li);
    }
    if (!refreshOnly && !$('sheet').open) $('sheet').showModal();
  }

  // ---------- Wiring ----------
  function applyToggles() {
    $('langBtn').textContent = LANGS[langIdx].label;
    $('speakBtn').classList.toggle('on', speakOn);
    $('speakBtn').textContent = speakOn ? '🔊' : '🔇';
    $('speakBtn').setAttribute('aria-pressed', String(speakOn));
  }
  $('langBtn').onclick = () => { langIdx = (langIdx + 1) % LANGS.length; localStorage.setItem('vk-lang', langIdx); applyToggles(); };
  $('speakBtn').onclick = () => { speakOn = !speakOn; localStorage.setItem('vk-speak', speakOn ? 'on' : 'off'); if (!speakOn) speechSynthesis.cancel(); applyToggles(); };
  $('micBtn').onclick = startListening;
  document.addEventListener('keydown', (e) => { if (e.code === 'Space' && document.activeElement === document.body) { e.preventDefault(); startListening(); } });
  $('typeForm').onsubmit = (e) => { e.preventDefault(); sendCommand($('typeInput').value); $('typeInput').value = ''; };
  $('examples').onclick = (e) => { if (e.target.tagName === 'BUTTON') sendCommand(e.target.textContent); };
  $('undoBtn').onclick = async () => {
    const { result, state: s } = await api('/api/undo', {});
    showReply(result); renderState(s);
  };
  $('resetBtn').onclick = async () => {
    if (!confirm('Reset to demo data? Your entries will be removed.')) return;
    const { state: s } = await api('/api/reset', {});
    $('reply').classList.add('hidden'); $('transcript').textContent = '';
    renderState(s);
  };
  $('search').oninput = () => state && renderState(state);
  $('sheet').addEventListener('close', () => { openCustomer = null; });
  $('phoneInput').onchange = async () => {
    if (!openCustomer) return;
    await api(`/api/customers/${openCustomer}/phone`, { phone: $('phoneInput').value });
    openSheet(openCustomer, true);
  };
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => {};
  if (!SR) setStatus('Voice needs Chrome/Edge — you can still type below.');

  applyToggles();
  api('/api/state').then((s) => renderState(s)).catch(() => setStatus('Server not reachable.'));
})();
