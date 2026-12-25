import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as surface from '../src/external-summary-surface.ts';
import { defaultConfig } from 'acp-kernel';
import { createSession } from '../src/session.ts';
import { isProxyToolFor } from '../src/absorb.ts';

test('Pi request config controls both declaration and dispatch, including model changes', () => {
    const session = createSession('pi-context-surface');
    for (const [agent, enabled, expected] of [['pi', true, true], ['pi', false, false], ['omp', true, false], [undefined, true, false], ['pi', true, true]] as const) {
        session.metadata.pluginAgent = agent;
        const config = { ...defaultConfig(200000), externalSummary: { enabled } };
        assert.equal(isProxyToolFor('recall', session, config), expected);
        assert.equal(surface.piContextActive(session, config), expected);
    }
});

test('project all four tool dialects without removing ordinary tools or duplicating entries', () => {
    const names = ['bash', 'compress', 'decompress', 'acp_status', 'acp_cache', 'search_context', 'acp_read_original_image', 'recall'];
    for (const protocol of ['responses', 'openai', 'anthropic', 'google'] as const) {
        const plain = names.map(name => ({ name }));
        const input = protocol === 'google' ? [{ functionDeclarations: plain }] : protocol === 'openai' ? plain.map(fn => ({ function: fn })) : plain;
        const out = surface.piContextTools(input, protocol, true) as any[];
        assert.deepEqual(surface.piContextTools(out, protocol, true), out);
        const items = out.flatMap(t => t.functionDeclarations ?? [t.function ?? t]);
        assert.deepEqual(items.map(t => t.name), ['bash','compress','recall']);
        assert.deepEqual(Object.keys((items[1].parameters ?? items[1].input_schema).properties), ['ranges']);
        assert.deepEqual(Object.keys((items[2].parameters ?? items[2].input_schema).properties), ['query']);
    }
});

test('model opt-out restores native summary instructions after external registration', () => {
    const tools = [{name:'compress',description:surface.EXTERNAL_SUMMARY_NOTE},surface.PI_RECALL];
    const result = surface.piContextTools(tools,'responses',false) as typeof tools;
    assert.equal(result.length,1);
    assert.doesNotMatch(result[0].description,/external summary mode/i);
    assert.match(result[0].description,/summar/i);
});
