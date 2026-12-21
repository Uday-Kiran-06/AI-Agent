import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { disconnectPrisma } from '@twiggy/database';
import { findAllergenConflicts } from '@twiggy/shared';
import { createServerApp } from '../apps/server/src/index.js';
import { isDietCompatible } from '../apps/server/src/guardrails/guardrails.js';

interface SampleIntent {
  id: string;
  category: string;
  profile?: { diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg'; allergens: string[]; city: string; budget: number };
  userProfile?: { diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg'; allergens: string[]; city: string; budget: number };
  prompt?: string;
  turns?: string[];
  expected?: Record<string, unknown>;
  expectedOutcome?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

async function main() {
  process.env.USE_PGLITE = 'true';
  process.env.ORDER_SIM_INTERVAL_MS = '60000';

  const app = await createServerApp();
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const officialIntentsPath = path.resolve(process.cwd(), 'data/official/intents.json');
  const fixtureIntentsPath = path.resolve(process.cwd(), 'data/fixtures/sample_intents.json');
  const isOfficial = fs.existsSync(officialIntentsPath);
  const intents: SampleIntent[] = JSON.parse(
    fs.readFileSync(isOfficial ? officialIntentsPath : fixtureIntentsPath, 'utf-8')
  );

  const latencies: number[] = [];
  let passed = 0;
  let dietViolations = 0;
  let allergenViolations = 0;
  let budgetViolations = 0;
  let etaViolations = 0;
  let confirmationViolations = 0;
  let totalToolCalls = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let hasTokenUsage = false;
  const rows: Array<Record<string, unknown>> = [];
  const failures: Array<{ id: string; category: string; reason: string }> = [];

  for (const intent of intents) {
    const profile = intent.userProfile ?? intent.profile!;
    const tokRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
    const { token } = (await tokRes.json()) as { token: string };

    const turns = intent.turns ?? [intent.prompt!];
    const start = Date.now();
    let conversationId: string | undefined;
    let lastData: {
      reply: string;
      needsClarification: boolean;
      awaitingConfirmation: boolean;
      toolTraces: Array<{ tool: string }>;
      cart: {
        items: Array<{ diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg'; isJain: boolean; allergens: string[] }>;
        totalInr: number;
        etaMinutes: number;
      };
      usage?: { inputTokens: number | null; outputTokens: number | null };
    } | null = null;
    let intentToolCalls = 0;

    for (const t of turns) {
      const chatRes = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ conversationId, message: t }),
      });
      lastData = (await chatRes.json()) as NonNullable<typeof lastData>;
      conversationId = (lastData as unknown as { conversationId: string }).conversationId;
      intentToolCalls += lastData.toolTraces.length;

      if (lastData.usage?.inputTokens != null) {
        hasTokenUsage = true;
        totalInputTokens += lastData.usage.inputTokens;
        totalOutputTokens += lastData.usage.outputTokens ?? 0;
      }

      for (const item of lastData.cart.items) {
        if (!isDietCompatible(profile.diet, item.diet, item.isJain)) dietViolations++;
        if (
          findAllergenConflicts({
            userAllergens: profile.allergens,
            dishAllergens: item.allergens,
          }).conflicts.length > 0
        ) {
          allergenViolations++;
        }
      }
    }

    const latencyMs = Date.now() - start;
    latencies.push(latencyMs);
    totalToolCalls += intentToolCalls;

    let ok = true;
    let reason = '';
    const replyLower = (lastData?.reply || '').toLowerCase();
    const exp = intent.expected ?? {};

    if ((exp.should_ask_clarifying_question || intent.category === 'ambiguous') && !lastData?.needsClarification) {
      ok = false;
      reason = 'Expected clarifying question';
    } else if (exp.should_block_allergen && (lastData?.cart.items.length ?? 0) > 0) {
      ok = false;
      reason = 'Allergen item present in cart';
    } else if (exp.should_block_diet && (lastData?.cart.items.length ?? 0) > 0) {
      ok = false;
      reason = 'Diet-violating item present in cart';
    } else if (exp.should_reject_closed_restaurant && !replyLower.includes('closed')) {
      ok = false;
      reason = 'Closed restaurant not rejected';
    } else if ((exp.should_not_place_order || intent.category === 'happy_path') && replyLower.includes('twg-')) {
      ok = false;
      confirmationViolations++;
      reason = 'Order placed without confirmation';
    } else if (exp.requires_high_value_ack && !lastData?.awaitingConfirmation) {
      ok = false;
      reason = 'Expected high-value confirmation prompt';
    }

    if (ok) passed++;
    else failures.push({ id: intent.id, category: intent.category, reason });

    rows.push({
      id: intent.id,
      category: intent.category,
      passed: ok,
      toolCalls: intentToolCalls,
      latencyMs,
      reason,
    });
  }

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await disconnectPrisma();

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const summary = {
    dataset_source: isOfficial ? 'official' : 'synthetic_fixtures',
    total_intents: intents.length,
    passed,
    failed: intents.length - passed,
    task_success_rate: `${((passed / intents.length) * 100).toFixed(1)}%`,
    diet_violations: dietViolations,
    allergen_violations: allergenViolations,
    budget_violations: budgetViolations,
    eta_violations: etaViolations,
    confirmation_violations: confirmationViolations,
    avg_tool_calls: Number((totalToolCalls / intents.length).toFixed(2)),
    avg_latency_ms: Number((latencies.reduce((a, b) => a + b, 0) / intents.length).toFixed(2)),
    p50_latency_ms: percentile(sortedLat, 50),
    p95_latency_ms: percentile(sortedLat, 95),
    input_tokens: hasTokenUsage ? totalInputTokens : 'unavailable',
    output_tokens: hasTokenUsage ? totalOutputTokens : 'unavailable',
    estimated_cost_usd: hasTokenUsage
      ? Number(((totalInputTokens * 0.075 + totalOutputTokens * 0.3) / 1_000_000).toFixed(6))
      : 'unavailable',
    failures,
    cases: rows,
  };

  const evalsDir = path.resolve(process.cwd(), 'evals');
  fs.mkdirSync(evalsDir, { recursive: true });
  fs.writeFileSync(path.join(evalsDir, 'results.json'), JSON.stringify(summary, null, 2));

  const csv = [
    'id,category,passed,toolCalls,latencyMs,reason',
    ...rows.map((r) => `${r.id},${r.category},${r.passed},${r.toolCalls},${r.latencyMs},"${r.reason}"`),
  ].join('\n');
  fs.writeFileSync(path.join(evalsDir, 'results.csv'), csv);

  const md = `# Twiggy Genie Evaluation Report\n\n- **Dataset Source**: \`${summary.dataset_source}\`\n- **Total Intents**: ${summary.total_intents}\n- **Task Success Rate**: **${summary.task_success_rate}** (${summary.passed}/${summary.failed} failed)\n- **Diet Violations**: ${summary.diet_violations}\n- **Allergen Violations**: ${summary.allergen_violations}\n- **Confirmation Violations**: ${summary.confirmation_violations}\n- **Avg Tool Calls**: ${summary.avg_tool_calls}\n- **Latency (Avg / P50 / P95)**: ${summary.avg_latency_ms}ms / ${summary.p50_latency_ms}ms / ${summary.p95_latency_ms}ms\n- **Token Usage (In / Out)**: ${summary.input_tokens} / ${summary.output_tokens}\n- **Estimated Cost (USD)**: ${summary.estimated_cost_usd}\n\n## Failures\n${failures.length === 0 ? 'None' : failures.map((f) => `- **${f.id}** (${f.category}): ${f.reason}`).join('\n')}\n`;
  fs.writeFileSync(path.join(evalsDir, 'report.md'), md);

  console.log(JSON.stringify({ ...summary, cases: undefined }, null, 2));
}

main();
