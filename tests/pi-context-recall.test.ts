import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { createCore, defaultConfig, type CoreMessage } from "acp-kernel";
import { getSession } from "../src/session.ts";
import { applyRanges } from "../src/stream.ts";
import { parseCompressInput } from "../src/compress-tool.ts";
import { resolvePiRecall, type ProxyToolCtx } from "../src/decompress-shared.ts";

function fixture(size = 1000): ProxyToolCtx {
    const core = createCore();
    const config = defaultConfig(200000, { compress: { minCompressRange: 0, minSummaryLength: 1, maxSummaryLength: 5000 }, preserveRecentMessages: 2, preserveRecentTokens: 0 });
    const session = getSession(`recall-${Math.random()}`);
    const messages: CoreMessage[] = Array.from({ length: 20 }, (_, i) => ({ id: `id${i}`, role: i % 2 ? "assistant" : "user", contentType: "text", text: `unique-${i} ${"x".repeat(size)}` }));
    const turn = core.processTurn({ messages, state: session.state, config, tokenCount: 9999, renderTags: "text-only" });
    session.state = turn.state;
    const ctx = { core, config, messages: turn.messages, session, log: () => {} };
    applyRanges(parseCompressInput({ content: [{ startId: "m00001", endId: "m00007", summary: "zebra topic early history", topic: "zebra" }] }), ctx);
    assert.ok(session.state.blocks.length);
    return ctx;
}

test("recall validates and dispatches complete refs or keywords", () => {
    const ctx = fixture();
    assert.equal(resolvePiRecall({ query: "  " }, ctx).outcome, "failure");
    const block = ctx.session.state.blocks[0]!.blockId;
    assert.match(resolvePiRecall({ query: ` ${block} ` }, ctx).text, /unique-0/);
    const message = resolvePiRecall({ query: " m00002 " }, ctx).text;
    assert.match(message, /unique-1/);
    assert.doesNotMatch(message, /unique-0|unique-2/);
    assert.match(resolvePiRecall({ query: "zebra m00002" }, ctx).text, /Found/);
    assert.match(resolvePiRecall({ query: "b99999" }, ctx).text, /not found/i);
    assert.match(resolvePiRecall({ query: "m99999" }, ctx).text, /not found/i);
});

test("large results use a private readable file", () => {
    const ctx = fixture(3000);
    const result = resolvePiRecall({ query: ctx.session.state.blocks[0]!.blockId }, ctx);
    const path = result.text.match(/written to: (.+)/)?.[1];
    assert.ok(path, result.text);
    assert.match(readFileSync(path, "utf8"), /unique-0/);
    assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("local misses never search or restore a derived parent", () => {
    const parent = fixture();
    const child = fixture();
    child.session.metadata.derivedFromSessionId = parent.session.id;
    child.session.state.blocks = [];
    child.session.blockContents.clear();
    assert.doesNotMatch(resolvePiRecall({ query: "zebra" }, child).text, /Found|unique-0/);
    assert.match(resolvePiRecall({ query: parent.session.state.blocks[0]!.blockId }, child).text, /not found/i);
});

test("cached originals restore one message and full nested blocks", () => {
    const ctx = fixture();
    const first = ctx.session.state.blocks[0]!;
    const full = ctx.session.blockContents.get(first.blockId)!.full.text;
    assert.match(full, /unique-1/);
    ctx.messages = [];
    assert.match(resolvePiRecall({ query: "m00002" }, ctx).text, /unique-1/);
    assert.doesNotMatch(resolvePiRecall({ query: "m00002" }, ctx).text, /unique-0|unique-2/);
    const parent = { ...first, blockId: "b999", directBlockIds: [first.blockId], tier: 2 as const };
    ctx.session.state.blocks.push(parent);
    ctx.session.blockContents.set(parent.blockId, { one: { text: "child summary", count: 1 }, full: { text: full, count: 7 } });
    assert.match(resolvePiRecall({ query: "b999" }, ctx).text, /unique-0/);
    assert.doesNotMatch(resolvePiRecall({ query: "b999" }, ctx).text, /child summary/);
});

test("recall refuses caller-selected session and output policy and keeps original text verbatim", () => {
    const ctx = fixture();
    for (const key of ["sessionId", "limit", "toFile"]) {
        assert.equal(resolvePiRecall({ query: "b1", [key]: "x" }, ctx).outcome, "failure");
    }
    const original = ctx.session.blockContents.get("b1")!.full;
    original.text += "\n\nRe-fold: actual user text";
    assert.match(resolvePiRecall({ query: "b1" }, ctx).text, /actual user text/);
});

test('missing originals are not replaced by a summary', () => {
    const ctx = fixture();
    ctx.messages = [];
    ctx.session.blockContents.clear();
    const result = resolvePiRecall({query:'b1'},ctx);
    assert.equal(result.outcome,'failure');
    assert.doesNotMatch(result.text,/zebra/);
});

test('a partial nested cache cannot substitute for full original history', () => {
    const ctx = fixture();
    const full = ctx.session.blockContents.get('b1')!.full;
    full.text = 'partial'; full.count = 1;
    assert.match(resolvePiRecall({query:'b1'},ctx).text,/unique-6/);
    ctx.messages=[];
    assert.equal(resolvePiRecall({query:'b1'},ctx).outcome,'failure');
});
