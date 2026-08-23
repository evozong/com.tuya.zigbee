'use strict';

/**
 * Tests — flow cards integrity (v9.0.368)
 *  - every flow card arg filter "driver_id=X" references an existing driver
 *  - no duplicate flow card ids
 *  - every flow card has an English title
 */

const assert = require('assert');
const path = require('path');

const testApi = global.describe && global.it ? global : require('node:test');
const { describe, it } = testApi;

const ROOT = path.join(__dirname, '..');
const app = require(path.join(ROOT, 'app.json'));

function flowCards() {
  const f = app.flow || {};
  return [
    ...(f.triggers || []).map(c => ({ ...c, _kind: 'trigger' })),
    ...(f.conditions || []).map(c => ({ ...c, _kind: 'condition' })),
    ...(f.actions || []).map(c => ({ ...c, _kind: 'action' })),
  ];
}

describe('flow cards integrity', () => {
  const driverIds = new Set(app.drivers.map(d => d.id));
  const cards = flowCards();

  it('has flow cards', () => {
    assert.ok(cards.length > 1000, `expected 1000+ cards, got ${cards.length}`);
  });

  it('no duplicate flow card ids', () => {
    const seen = new Set();
    const dupes = [];
    for (const c of cards) {
      const key = `${c._kind}:${c.id}`;
      if (seen.has(key)) {dupes.push(key);}
      seen.add(key);
    }
    assert.deepStrictEqual(dupes, [], dupes.slice(0, 10).join(', '));
  });

  it('every driver_id filter references an existing driver', () => {
    const bad = [];
    for (const c of cards) {
      for (const arg of c.args || []) {
        if (arg.type !== 'device' || !arg.filter) {continue;}
        const ids = String(arg.filter).match(/driver_id=([A-Za-z0-9_]+)/g) || [];
        for (const m of ids) {
          const id = m.split('=')[1];
          if (!driverIds.has(id)) {bad.push(`${c.id} → ${id}`);}
        }
      }
    }
    assert.deepStrictEqual(bad, [], bad.slice(0, 10).join(', '));
  });

  it('every flow card has an English title', () => {
    const bad = cards.filter(c => !c.title || !(typeof c.title === 'string' || c.title.en));
    assert.deepStrictEqual(bad.map(c => c.id), [], 'cards without title');
  });
});
