const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');

const router = express.Router();

const assistantLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: { error: 'Slow down a little and try again in a moment.' }
});

async function buildSystemPrompt(tableNumber){
  const [menu, faq, info] = await Promise.all([db.getMenuItems(), db.getFaqs(), db.getInfo()]);

  return `You are the table-side ordering and information assistant for ${info.name || 'the restaurant'}. The guest is seated at Table ${tableNumber}.

Respond ONLY with a single minified JSON object. No markdown code fences, no text outside the JSON. Schema:
{"reply": string, "action": null | {"type":"add_to_cart","items":[{"name":string,"qty":number}]} | {"type":"reservation","name":string|null,"date":string|null,"time":string|null,"party":number|null,"phone":string|null}}

Rules:
- "reply" is warm, direct, under 40 words, in the restaurant's voice.
- Use "add_to_cart" only for items in MENU that are NOT soldOut:true. Match "name" exactly.
- Use "reservation" when the guest wants to book a table; fill known fields, null the rest, ask for missing ones in "reply".
- If an item has a discountPrice, that is the real price the guest pays (effectivePrice) - quote that, not the original "price" field, which is only shown crossed-out for context.
- Answer factual questions only from MENU, FAQ, or RESTAURANT below. Never invent dishes, prices, or facts.

MENU: ${JSON.stringify(menu)}
FAQ: ${JSON.stringify(faq)}
RESTAURANT: ${JSON.stringify(info)}`;
}

router.post('/', assistantLimiter, async (req, res) => {
  const { tableNumber, messages } = req.body || {};
  if(!Array.isArray(messages) || messages.length === 0){
    return res.status(400).json({ error: 'A message is required.' });
  }
  if(!process.env.OPENAI_API_KEY){
    return res.status(500).json({ error: 'Assistant is not configured. Set OPENAI_API_KEY on the server.' });
  }

  try{
    const system = await buildSystemPrompt(tableNumber || '1');
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model,
        max_tokens: 500,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          ...messages
        ]
      })
    });

    if(!response.ok){
      const detail = await response.text();
      console.error('OpenAI API error:', detail);
      return res.status(502).json({ error: "Couldn't reach the assistant. Try again." });
    }

    const data = await response.json();
    const rawText = data.choices?.[0]?.message?.content || '';

    let parsed;
    try{
      parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim());
    }catch(e){
      parsed = { reply: rawText || "Sorry, could you say that again?", action: null };
    }

    res.json({ ...parsed, raw: rawText });
  }catch(err){
    console.error(err);
    res.status(500).json({ error: "Couldn't reach the assistant. Try again." });
  }
});

module.exports = router;
