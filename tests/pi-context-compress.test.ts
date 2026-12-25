import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as surface from '../src/external-summary-surface.ts';

test('Pi ranges translate into external work without model-provided summary policy', () => {
    const range = { start: 'm00001', end: 'm00003', topic: 'setup' };
    const ranges = [range,{start:'m00004',end:'m00005'}];
    assert.deepEqual(surface.piRangeInput(JSON.stringify({ ranges })), { content: [
        {startId:range.start,endId:range.end,topic:'setup'}, {startId:'m00004',endId:'m00005'}
    ] });
    for (const input of [{ranges:[]},{ranges,summary:'x'},{content:[]},{ranges:[null]}, {ranges:[{...range,start:''}]},
        ...['summaryMaxChars','summary','model','retry'].map(key=>({ranges:[range,{...range,[key]:1}]}))]) {
        assert.equal(surface.piRangeInput(input), undefined);
    }
});
