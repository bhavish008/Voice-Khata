# वॉइस खाता · Voice Khata

**Udhaar ledger by voice for India's small shopkeepers.**
A kirana owner taps the mic and says *"Ramesh ko 200 udhaar diye"* — Voice Khata writes it in Ramesh's khata and speaks back *"रमेश के खाते में ₹200 उधार लिख दिया। अब कुल बाकी ₹570।"* No typing, no forms, no English needed.

Theme: **Livelihoods and small business**.

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000**. No API keys and no `.env` file are needed.

> Voice input works in Chrome / Edge on `localhost` or `https` (browser rule for microphones).
> In other browsers, type the same sentence in the box or tap an example chip — the parser is identical.

Without Docker: `node server/index.js` (Node 18+, zero npm dependencies). Tests: `npm test`.

## What you can say

| You say | What happens |
|---|---|
| `Ramesh ko 200 udhaar diye` / `रमेश को 200 रुपये उधार दिए` | +₹200 udhaar on Ramesh |
| `Sunita ko 50 rupaye ka doodh diya` | +₹50 udhaar, note "doodh" |
| `Pappu 500 ka saaman le gaya` | +₹500 udhaar |
| `Sharma ji ne dedh sau lautaye` | ₹150 payment from Sharma ji |
| `Mohan se 300 mile` / `Ramesh paid 100` | payment received |
| `Ramesh ka hisaab batao` / `रमेश का कितना बाकी है` | speaks Ramesh's balance |
| `sabka total batao` | total due, top debtor, today's collection |
| `galat ho gaya, hata do` | undo the last entry |

Understands digits, Hindi number words (*do sau, dedh sau, dhai hazaar, saade teen sau*), Devanagari or Latin script, and English. The same customer is matched across scripts and small spelling slips (रमेश = Ramesh = Rames).

## How it works

```
Browser mic ──(Web Speech API, hi-IN / en-IN)──► text
text ──► POST /api/command ──► offline parser (server/parser.js)
                                 ├─ Devanagari → Latin transliteration
                                 ├─ Hindi number words → amount
                                 ├─ particles ko / ne / se → who owes whom
                                 └─ (optional) AI fallback if a key is set
       ◄── reply in Hindi + English ◄── ledger (server/store.js, JSON file)
Browser speaker ◄──(speechSynthesis)── spoken confirmation
```

- **Offline-first:** the core parser is rules, not an AI call — fast, free, works with no key.
- **Optional AI fallback:** set `LLM_API_KEY` (any OpenAI-compatible API) and sentences the parser can't understand are sent to the model. Without a key the UI shows *"AI fallback: key not set"*.
- **Undo instead of confirm dialogs:** every entry is saved instantly and can be undone by voice ("galat") or one tap — keeps the counter moving.
- **WhatsApp reminder:** each khata has a one-tap pre-filled Hindi reminder (`wa.me` link, no API).

## Project layout

```
server/index.js    HTTP server, routes, bilingual replies
server/parser.js   Hindi/Hinglish/English command parser
server/store.js    ledger (JSON file, atomic writes)
server/llm.js      optional AI fallback
public/            mobile-first web app (HTML/CSS/JS)
test/              parser tests (node --test)
```

## Environment variables

See `.env.example`. All optional: `PORT`, `SEED_DEMO`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`.
