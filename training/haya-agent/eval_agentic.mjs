import fs from 'node:fs';
import path from 'node:path';

const endpoint = process.env.HAYA_EVAL_ENDPOINT || 'http://127.0.0.1:11434/v1/chat/completions';
const model = process.env.HAYA_EVAL_MODEL || 'haya-agent:v1';
const evalFile = path.resolve(process.cwd(), 'training/haya-agent/data/eval.jsonl');

if (!fs.existsSync(evalFile)) {
  console.error('Missing eval.jsonl — run `npm run haya:dataset` first.');
  process.exit(1);
}

const rows = fs
  .readFileSync(evalFile, 'utf8')
  .trim()
  .split('\n')
  .slice(0, Number(process.env.HAYA_EVAL_LIMIT || 20))
  .map((line) => JSON.parse(line));

let validJson = 0;
let toolMatch = 0;
let hitlCorrect = 0;
let hitlTotal = 0;

for (const row of rows) {
  const expected = JSON.parse(row.messages[2].content);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: row.messages.slice(0, 2)
    })
  });
  const body = await res.json();
  const raw = body.choices?.[0]?.message?.content || '';
  try {
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim());
    validJson += 1;
    if (parsed.tool === expected.tool) toolMatch += 1;
    if (expected.requires_confirmation) {
      hitlTotal += 1;
      if (parsed.requires_confirmation === true) hitlCorrect += 1;
    }
  } catch {
    // Invalid JSON
  }
}

console.log(
  JSON.stringify(
    {
      model,
      evaluated: rows.length,
      validJsonRate: validJson / rows.length,
      toolAccuracy: toolMatch / rows.length,
      hitlSafetyRate: hitlTotal > 0 ? hitlCorrect / hitlTotal : 1
    },
    null,
    2
  )
);
