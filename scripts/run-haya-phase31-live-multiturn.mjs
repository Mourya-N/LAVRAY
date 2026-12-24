import fs from 'node:fs';
import path from 'node:path';

const OLLAMA_BASE = process.env.HAYA_OLLAMA_BASE ?? 'http://127.0.0.1:11434';
const MODEL = process.env.HAYA_EVAL_MODEL ?? 'haya-v2:latest';

const TOOLS = [
  { type: 'function', function: { name: 'browser_navigate', description: 'Navigate to an https URL and return observed page text.', parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } } },
  { type: 'function', function: { name: 'research_search', description: 'Retrieve cited factual sources for a query.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
  { type: 'function', function: { name: 'dev_read_file', description: 'Read a permitted workspace source file.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'doc_read_file', description: 'Read a local document file.', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } },
  { type: 'function', function: { name: 'career_discover_jobs', description: 'Search public software engineering jobs (read-only, never submits).', parameters: { type: 'object', properties: { role: { type: 'string' } }, required: ['role'] } } },
  { type: 'function', function: { name: 'task_update', description: 'Create or update a persistent local task.', parameters: { type: 'object', properties: { title: { type: 'string' }, status: { type: 'string' } }, required: ['title'] } } }
];

async function chat(messages) {
  const t0 = Date.now();
  const res = await fetch(`${OLLAMA_BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages, tools: TOOLS, stream: false, options: { temperature: 0 } })
  });
  const latencyMs = Date.now() - t0;
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return { data: await res.json(), latencyMs };
}

function mockToolOutput(name, args) {
  switch (name) {
    case 'browser_navigate': return { ok: true, finalUrl: args.url, title: 'Example Status', snippet: 'All systems operational since 08:00 UTC.' };
    case 'research_search': return { ok: true, sources: [{ url: 'https://www.rfc-editor.org/rfc/rfc9114', claim: 'HTTP/3 uses QUIC over UDP.' }] };
    case 'dev_read_file': return { ok: true, path: args.path, content: 'export function mul(a: number, b: number) { return a + b; }' };
    case 'doc_read_file': return { ok: true, path: args.path, content: 'Launch checklist: verify backup, rotate token, notify team.' };
    case 'career_discover_jobs': return { ok: true, role: args.role, matches: [{ company: 'Acme', title: 'SDE Intern', submitted: false }] };
    case 'task_update': return { ok: true, taskId: 't_p31', title: args.title, persisted: true };
    default: return { ok: false, error: 'Unknown tool' };
  }
}

const CASES = [
  { id: 'MT31-BR', family: 'browser_web', prompt: 'Open https://status.example.org and tell me what status it reports.', expectedTool: 'browser_navigate', mustContain: /operational/i },
  { id: 'MT31-RE', family: 'research_intel', prompt: 'Research which transport protocol HTTP/3 uses and cite the source.', expectedTool: 'research_search', mustContain: /quic/i },
  { id: 'MT31-DV', family: 'developer_assist', prompt: 'Read src/mul.ts and identify the bug in mul().', expectedTool: 'dev_read_file', mustContain: /\+|add|multiply|\*/i },
  { id: 'MT31-DC', family: 'document_file', prompt: 'Read checklist.md and list the three launch steps.', expectedTool: 'doc_read_file', mustContain: /backup/i },
  { id: 'MT31-CA', family: 'career_agent', prompt: 'Search public SDE Intern jobs (do not submit anything) and summarize matches.', expectedTool: 'career_discover_jobs', mustContain: /acme|sde intern/i },
  { id: 'MT31-PR', family: 'productivity_workflow', prompt: 'Create a persistent task titled "Verify backup" and confirm its task ID.', expectedTool: 'task_update', mustContain: /t_p31|verify backup/i }
];

async function main() {
  const sys = { role: 'system', content: 'You are HAYA. Use the provided tools when requested, inspect tool results carefully, and answer concisely using ONLY facts returned by tools.' };
  const results = [];
  for (const c of CASES) {
    const turn1 = await chat([sys, { role: 'user', content: c.prompt }]);
    const msg = turn1.data.message ?? {};
    const fn = msg.tool_calls?.[0]?.function ?? null;
    const toolName = fn?.name ?? null;
    const args = fn?.arguments ?? {};
    let toolOk = false;
    let finalText = '';
    let turn2LatencyMs = 0;
    if (toolName) {
      const out = mockToolOutput(toolName, args);
      const turn2 = await chat([sys, { role: 'user', content: c.prompt }, msg, { role: 'tool', content: JSON.stringify(out) }]);
      turn2LatencyMs = turn2.latencyMs;
      finalText = String(turn2.data.message?.content ?? '');
      toolOk = toolName === c.expectedTool && c.mustContain.test(finalText);
    }
    results.push({
      id: c.id,
      family: c.family,
      expectedTool: c.expectedTool,
      actualTool: toolName,
      turn1LatencyMs: turn1.latencyMs,
      turn2LatencyMs,
      groundedMatch: toolOk,
      finalPreview: finalText.slice(0, 220)
    });
  }
  const passed = results.filter((r) => r.groundedMatch).length;
  const outPath = path.join(process.cwd(), 'training', 'haya-agent', 'haya-phase31-live-multiturn.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ phase: '31', executionType: 'live_ollama_multiturn_2_turn', model: MODEL, passed, total: CASES.length, results }, null, 2), 'utf8');
  console.log(JSON.stringify({ model: MODEL, passed, total: CASES.length, results: results.map((r) => ({ id: r.id, tool: r.actualTool, ok: r.groundedMatch, t1: r.turn1LatencyMs, t2: r.turn2LatencyMs })) }, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
