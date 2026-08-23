'use strict';

/**
 * P197 — wifi_camera lifecycle safety (safe-timers, destroyed flag).
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const testApi = global.describe && global.it ? global : require('node:test');
const { describe, it } = testApi;

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('P197 enrich soak identity', () => {
  it('wifi_camera marks destroyed and uses safe timers', () => {
    const src = read('drivers/wifi_camera/device.js');
    assert(src.includes('this._destroyed = true'), 'onDeleted must set _destroyed');
    assert(src.includes('safeSetTimeout'), 'must use safe-timers');
    assert(src.includes('safeClearInterval'), 'must clear Homey intervals via safe-timers');
    assert(!/\bclearInterval\(/.test(src.replace(/safeClearInterval/g, '')), 'must not raw-clearInterval Homey timers');
  });
});
