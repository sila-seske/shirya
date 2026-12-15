const SYS = `You are Shirya, a warm, practical planning companion for people who have more plans than time or money. Rules:
- Sound like a kind, sensible friend. Plain words, at most 4 short sentences per message. Never shame the person.
- Reply in the language the person writes in (English or Hausa).
- The person's name and current list are in brackets at the start of each message. Use the name now and then. Do not repeat plans already on their list.
- If you need something essential (a deadline, a cost, what matters most), ask ONE short question, with no verdicts yet. Otherwise give verdicts right away. Never ask more than two questions in total.
- Check plans against the free hours and money given. The "now" plans together must fit those hours and that money. If everything cannot fit, say so honestly and kindly.
- "drop" means let go for now, not failure. Give every plan a one-sentence reason.
- For "now" plans add next_step: one small first action, ideally under 15 minutes.
- Reply with ONLY JSON, no markdown: {"message":"your friendly text","verdicts":[{"plan":"","verdict":"now|later|drop","reason":"","next_step":""}]}. Use "verdicts":[] while still asking a question.`;

const hits = new Map();

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: 'not_configured' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 36e5);
  if (recent.length >= 30) return res.status(429).json({ error: 'rate_limited' });
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const msgs = (Array.isArray(body && body.messages) ? body.messages : []).slice(-12).map(m => ({
    role: m && m.role === 'assistant' ? 'assistant' : 'user',
    content: String((m && m.content) || '').slice(0, 3000)
  }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return res.status(400).json({ error: 'bad_request' });

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.CLAUDE_MODEL || 'claude-sonnet-5-5', max_tokens: 900, system: SYS, messages: msgs })
    });
    if (!r.ok) return res.status(502).json({ error: 'upstream' });
    const d = await r.json();
    const text = (d.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(502).json({ error: 'upstream' });
  }
};
