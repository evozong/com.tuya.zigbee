'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');

describe('P204 email/forum/github triage fixes', () => {
  it('clrdrnya is only on presence_sensor_radar and forbidden on mmwave', () => {
    const reg = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'data/user-misattribution-registry.json'), 'utf8')
    );
    const hit = (reg.cases || []).find((e) => e.id === 'presence-radar-clrdrnya');
    assert.ok(hit, 'misattribution case presence-radar-clrdrnya');
    assert.equal(hit.canonicalDriver, 'presence_sensor_radar');
    assert.ok(hit.forbiddenDrivers.includes('motion_sensor_radar_mmwave'));

    const presence = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'drivers/presence_sensor_radar/driver.compose.json'), 'utf8')
    );
    const mfrs = (presence.zigbee?.manufacturerName || []).map((m) => String(m).toLowerCase());
    assert.ok(mfrs.includes('_tze204_clrdrnya'));

    const mmwave = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'drivers/motion_sensor_radar_mmwave/driver.compose.json'), 'utf8')
    );
    const bad = (mmwave.zigbee?.manufacturerName || []).filter((m) =>
      String(m).toLowerCase().includes('clrdrnya')
    );
    assert.equal(bad.length, 0, 'clrdrnya must not be on motion_sensor_radar_mmwave');
  });
});
