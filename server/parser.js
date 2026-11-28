// Voice Khata — offline parser for Hindi / Hinglish / English shop-ledger commands.
// No API keys, no network: turns "Ramesh ko 200 udhaar diye" or "रमेश ने 100 रुपये दिए"
// into a structured intent the ledger can execute.

// ---------- 1. Devanagari -> Latin transliteration ----------
const CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f', 'य़': 'y'
};
const NUKTA_FORMS = { 'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f' };
const VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o'
};
const MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e',
  'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o'
};
const HALANT = '्';
const NUKTA = '़';

function transliterate(text) {
  let out = '';
  const chars = Array.from(text.normalize('NFC'));
  for (let i = 0; i < chars.length; i++) {
    let c = chars[i];
    const code = c.charCodeAt(0);
    if (code >= 0x0966 && code <= 0x096F) { out += String(code - 0x0966); continue; } // Devanagari digits
    if (CONSONANTS[c] !== undefined) {
      let base = CONSONANTS[c];
      if (chars[i + 1] === NUKTA) { base = NUKTA_FORMS[c] || base; i++; }
      const next = chars[i + 1];
      if (next === HALANT) { out += base; i++; continue; }
      if (MATRAS[next] !== undefined) { out += base + MATRAS[next]; i++; continue; }
      // inherent 'a' — dropped at the end of a word (schwa deletion)
      const endOfWord = next === undefined || !/[ऀ-ॿ]/.test(next) || next === 'ं' || next === 'ँ';
      out += endOfWord && next !== 'ं' && next !== 'ँ' ? base : base + 'a';
      continue;
    }
    if (VOWELS[c] !== undefined) { out += VOWELS[c]; continue; }
    if (c === 'ं' || c === 'ँ') { out += 'n'; continue; }
    if (c === 'ः') { out += 'h'; continue; }
    if (c === '।' || c === '॥') { out += '.'; continue; }
    if (c === NUKTA || c === HALANT) continue;
    out += c;
  }
  return out;
}

// Loose spelling key so "udhaar" == "udhar" == "उधार" and "kitna" == "कितना".
function skeleton(word) {
  return word
    .toLowerCase()
    .replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/w/g, 'v').replace(/z/g, 'j').replace(/ph/g, 'f')
    .replace(/([bcdfghjklmnpqrstvxy])\1/g, '$1')
    .replace(/(?<=[bcdfghjklmnpqrstvxyh])a(?=[bcdfghjklmnpqrstvxy])/g, '');
}

// ---------- 2. Number words ----------
const UNITS = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, tin: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, che: 6, chhah: 6, six: 6, saat: 7, seven: 7,
  aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, gyarah: 11, baarah: 12, barah: 12,
  terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnees: 19,
  bees: 20, twenty: 20, pachchees: 25, pachees: 25, tees: 30, thirty: 30, chalees: 40,
  chalis: 40, forty: 40, pachaas: 50, pachas: 50, fifty: 50, saath: 60, sixty: 60,
  sattar: 70, seventy: 70, assi: 80, eighty: 80, nabbe: 90, ninety: 90
};
const MULTIPLIERS = { sau: 100, hundred: 100, hazaar: 1000, hazar: 1000, thousand: 1000, lakh: 100000, lac: 100000 };
const FRACTIONS = { dedh: 1.5, dhai: 2.5, dhaai: 2.5, sawa: 1.25, saade: 0.5, sadhe: 0.5 };
const CURRENCY = new Set(['rupaye', 'rupay', 'rupae', 'rupee', 'rupees', 'rupiya', 'rupiye', 'rupe', 'rs', 'rupaiya', 'inr', 'rupaa']);
// Words that are numbers but also common Hindi words — only numbers when next to a multiplier/currency.
const AMBIGUOUS = new Set(['do', 'saath', 'das', 'tin', 'che', 'char', 'ek', 'nau', 'one']);

function isCurrency(t) { return CURRENCY.has(t) || CURRENCY.has(t.replace(/s$/, '')) || /^rupa?[iy]?[ea]?$/.test(t); }

function numberTokenValue(tokens, i) {
  const t = tokens[i];
  if (/^\d+(\.\d+)?$/.test(t)) return { kind: 'num', value: parseFloat(t) };
  if (MULTIPLIERS[t]) return { kind: 'mult', value: MULTIPLIERS[t] };
  if (FRACTIONS[t]) return { kind: 'frac', value: FRACTIONS[t] };
  if (UNITS[t] !== undefined) {
    if (AMBIGUOUS.has(t)) {
      const n = tokens[i + 1];
      if (!n || !(MULTIPLIERS[n] || isCurrency(n) || /^\d/.test(n))) return null;
    }
    return { kind: 'num', value: UNITS[t] };
  }
  return null;
}

// Finds the first spoken amount. Returns { value, start, end } (token indices) or null.
function extractAmount(tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!numberTokenValue(tokens, i)) continue;
    let total = 0, current = 0, j = i, frac = null, saade = false;
    while (j < tokens.length) {
      const v = numberTokenValue(tokens, j);
      if (!v) break;
      if (v.kind === 'frac') { if (tokens[j] === 'saade' || tokens[j] === 'sadhe') saade = true; else frac = v.value; }
      else if (v.kind === 'num') current += v.value;
      else if (v.kind === 'mult') {
        let base = current || 1;
        if (frac && !current) base = frac;
        if (saade) base += 0.5;
        current = base * v.value; frac = null; saade = false;
        if (v.value >= 1000) { total += current; current = 0; }
      }
      j++;
    }
    const value = Math.round(total + current);
    if (value > 0) return { value, start: i, end: j };
  }
  return null;
}

// ---------- 3. Intent detection ----------
const K = (list) => new Set(list.map(skeleton));
const KW = {
  credit: K(['udhaar', 'udhar', 'udhari', 'credit', 'baki', 'baaki', 'likho', 'likh', 'likhdo', 'likhna', 'le', 'gaya', 'gayi', 'gaye', 'liya', 'liye', 'saaman', 'saman', 'samaan', 'owes', 'lent', 'loan']),
  paid: K(['jama', 'chukaya', 'chukaye', 'lautaya', 'lautaye', 'lautae', 'wapas', 'vapas', 'vaapas', 'paid', 'pays', 'payment', 'returned', 'mile', 'mila', 'received', 'bhare', 'bhara', 'bharaa']),
  give: K(['diye', 'diya', 'die', 'diyaa', 'de', 'dena', 'gave', 'given', 'give']),
  query: K(['kitna', 'kitne', 'kitni', 'hisaab', 'hisab', 'balance', 'batao', 'bataao', 'bata', 'dikhao', 'kya', 'how', 'much', 'show', 'check', 'owe']),
  summary: K(['sabka', 'sab', 'total', 'kul', 'saare', 'sare', 'everyone', 'all', 'summary', 'poora', 'pura', 'aaj']),
  undo: K(['galat', 'galti', 'cancel', 'undo', 'hatao', 'hata', 'mitao', 'mita', 'wrong', 'delete', 'remove'])
};
const PARTICLES = new Set(['ko', 'ne', 'se', 'ka', 'ki', 'ke', 'par', 'pe', 'mein', 'me', 'to', 'for', 'from']);
const STOP = K(['ji', 'jee', 'bhai', 'bhaiya', 'didi', 'aunty', 'uncle', 'ab', 'aaj', 'abhi', 'mera', 'mere', 'meri', 'humne', 'maine', 'mai', 'main', 'ham', 'hum', 'hai', 'hain', 'tha', 'thi', 'the', 'aur', 'and', 'please', 'plz', 'khaata', 'khata', 'khaate', 'khate', 'account', 'naam', 'naya', 'on', 'of', 'a', 'an', 'i', 'he', 'she', 'has', 'have', 'is', 'does', 'did', 'today', 'kal', 'wala', 'wali', 'vala', 'vali', 'ka', 'ko', 'ki', 'ke', 'ne', 'se', 'me', 'mein', 'par', 'pe', 'to', 'for', 'from', 'gaya', 'gayi', 'liya', 'diya', 'diye', 'die', 'de', 'do']);
const HONORIFICS = new Set(['ji', 'jee', 'bhai', 'bhaiya', 'didi', 'aunty', 'uncle', 'sahab', 'saab', 'madam', 'sir', 'chacha', 'chachi', 'mausi', 'bhabhi']);

function tokenize(text) {
  const latin = transliterate(String(text || ''))
    .toLowerCase()
    .replace(/₹\s*/g, ' rs ')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/(\d)\s*(k)\b/g, '$1 hazaar')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[^a-z0-9.\s]/g, ' ')
    .replace(/\.(?!\d)/g, ' ');
  // Devanagari particles transliterate with long vowels (का -> kaa); fold them to one spelling.
  const FOLD = { kaa: 'ka', kee: 'ki', men: 'mein', mai: 'mein', nee: 'ne', see: 'se', koo: 'ko' };
  return latin.split(/\s+/).filter(Boolean).map((t) => FOLD[t] || t);
}

function has(tokens, set) { return tokens.some((t) => set.has(skeleton(t))); }

function isNameish(t) {
  return t.length > 1 && !/^\d/.test(t) && !STOP.has(skeleton(t)) && !isCurrency(t) &&
    !MULTIPLIERS[t] && UNITS[t] === undefined && !FRACTIONS[t] &&
    !Object.values(KW).some((s) => s.has(skeleton(t)));
}

// Name = 1–2 meaningful words right before a particle (ko/ne/se/ka...), else the first meaningful word.
function extractName(tokens, amount) {
  const inAmount = (i) => amount && i >= amount.start && i < amount.end;
  for (let i = 0; i < tokens.length; i++) {
    if (!PARTICLES.has(tokens[i]) || i === 0) continue;
    const words = [];
    let j = i - 1;
    while (j >= 0 && words.length < 3 && !inAmount(j) && (isNameish(tokens[j]) || HONORIFICS.has(tokens[j]))) { words.unshift(tokens[j]); j--; }
    const clean = words.filter((w) => !HONORIFICS.has(w) || words.length === 1);
    if (clean.length && clean.some(isNameish)) return { words: clean, particle: tokens[i] };
  }
  // English patterns: "gave Ramesh 200", "Ramesh paid 100"
  for (let i = 0; i < tokens.length; i++) {
    if (!inAmount(i) && isNameish(tokens[i])) {
      const words = [tokens[i]];
      if (tokens[i + 1] && !inAmount(i + 1) && isNameish(tokens[i + 1])) words.push(tokens[i + 1]);
      return { words, particle: null };
    }
  }
  return null;
}

function extractNote(tokens, amount) {
  if (!amount) return '';
  let i = amount.end;
  if (tokens[i] && isCurrency(tokens[i])) i++;
  if (['ka', 'ki', 'ke', 'of', 'for'].includes(tokens[i])) {
    const words = [];
    for (let j = i + 1; j < tokens.length && words.length < 3; j++) {
      const t = tokens[j];
      if (Object.values(KW).some((s) => s.has(skeleton(t))) || PARTICLES.has(t) || STOP.has(skeleton(t))) break;
      words.push(t);
    }
    return words.join(' ');
  }
  return '';
}

function parseCommand(text) {
  const tokens = tokenize(text);
  if (!tokens.length) return { intent: 'unknown', tokens };
  const amount = extractAmount(tokens);
  const name = extractName(tokens, amount);
  const base = { tokens, amount: amount ? amount.value : null, name: name ? name.words.join(' ') : null };

  if (has(tokens, KW.undo)) return { ...base, intent: 'undo' };

  if (!amount) {
    const askSummary = has(tokens, KW.summary) && (!name || has(tokens, K(['sabka', 'sab', 'total', 'kul', 'everyone', 'all', 'summary'])));
    if (askSummary) return { ...base, intent: 'summary' };
    const justName = tokens.length === 1 || (tokens.length === 2 && HONORIFICS.has(tokens[1]));
    if (name && (has(tokens, KW.query) || justName)) return { ...base, intent: 'query' };
    if (name && (has(tokens, KW.credit) || has(tokens, KW.paid) || has(tokens, KW.give))) return { ...base, intent: 'need_amount' };
    return { ...base, intent: 'unknown' };
  }
  if (!name) return { ...base, intent: 'need_name' };

  const note = extractNote(tokens, amount);
  const particle = name.particle;
  const paidWord = has(tokens, KW.paid);
  const creditWord = has(tokens, KW.credit);
  const giveWord = has(tokens, KW.give);
  const english = tokens.includes('gave') || tokens.includes('paid') || tokens.includes('lent');

  let intent = null;
  if (paidWord && !has(tokens, K(['udhaar', 'udhar', 'credit']))) intent = 'payment';
  else if (has(tokens, K(['udhaar', 'udhar', 'udhari', 'credit', 'likho', 'likh', 'saaman', 'saman', 'owes', 'lent']))) intent = 'credit';
  else if (particle === 'ne' && giveWord) intent = 'payment';            // "Ramesh ne 100 diye" -> he paid
  else if (particle === 'se' && (giveWord || creditWord)) intent = 'payment'; // "Ramesh se 100 liye"
  else if (particle === 'ko' && giveWord) intent = 'credit';             // "Ramesh ko 200 diye" -> gave on credit
  else if (english && tokens.includes('gave') && tokens[0] !== name.words[0]) intent = 'credit';
  else if (english && tokens.includes('gave')) intent = 'payment';
  else if (creditWord) intent = 'credit';
  else if (particle === 'ko' || particle === 'ka' || particle === 'ke') intent = 'credit';
  else intent = 'credit'; // most common shop action; undo is one tap away

  return { ...base, intent, note };
}

// Stable key for matching the same customer across scripts and spellings.
function nameKey(name) {
  return skeleton(transliterate(String(name)).toLowerCase())
    .split(/\s+/).filter((w) => w && !HONORIFICS.has(w)).join(' ')
    .replace(/a\b/g, '').replace(/h\b/g, '');
}

module.exports = { transliterate, skeleton, tokenize, extractAmount, parseCommand, nameKey };
