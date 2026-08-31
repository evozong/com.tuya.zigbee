'use strict';

const LightBase = require('../../lib/devices/UnifiedLightBase');
const { UniversalDPSender } = require('../../lib/tuya/UniversalDPSender');

const DP_TYPE_NAMES = { 0: 'raw', 1: 'bool', 2: 'value', 3: 'string', 4: 'enum', 5: 'bitmap' };

/**
 * X3-style dimmer knob switch: top-left power button + knob drive a
 * dimmable/tunable-white channel (DP102/103/107), the C/W button just
 * flips the knob's adjustment_mode (DP105) between brightness/color temp,
 * and the two bottom buttons are independent relay gangs — bottom-left =
 * DP121 (onoff.gang2), bottom-right = DP122 (onoff.gang3). Confirmed by live
 * capture on _TZE284_tgeqdjgk: a physical press reports only DP121/122; there
 * are NO separate scene/press-event DPs (111/112). The DP numbers do not match
 * the generic DP1/2/3 scheme UnifiedLightBase assumes, so on/off/dim/color-temp
 * writes are overridden below.
 */
class DimmerKnobSceneSwitchDevice extends LightBase {

  get mainsPowered() { return true; }

  get lightCapabilities() { return ['onoff', 'dim', 'light_temperature']; }

  get dpSender() { return this._dpSender || (this._dpSender = new UniversalDPSender(this)); }

  /**
   * UnifiedLightBase's own _sendTuyaDPCommand() falls back to
   * cluster.dataRequest()/cluster.setData(), neither of which exist on the
   * registered Tuya cluster (it only exposes a `datapoint` command) and
   * tuyaEF00Manager is never instantiated for light-base devices, so that
   * path always throws "No Tuya send method". UniversalDPSender tries the
   * actual `datapoint` command (and several other fallbacks), so use it here.
   */
  async _sendTuyaDPCommand(dp, value, datatype) {
    const typeName = DP_TYPE_NAMES[datatype] || 'value';
    const ok = await this.dpSender.sendDP(dp, value, typeName);
    if (!ok) { this.error(`[DIMMER-KNOB-SCENE] Failed to send DP${dp}`); }
    return ok;
  }

  get dpMappings() {
    return {
      102: { capability: 'onoff', transform: (v) => v === 1 || v === true },
      103: { capability: 'dim', divisor: 1000, min: 0, max: 1 },
      // Tuya's raw color_temp DP is 0=cold..1000=warm, the opposite of Homey's
      // light_temperature (0=cold..1=warm expected the other way by this app's
      // own convention, see bulb_rgb/bulb_rgbw/bulb_rgb_led which all invert it).
      107: { capability: 'light_temperature', transform: (v) => 1 - Math.max(0, Math.min(1000, v)) / 1000 },
      106: { capability: 'power_on_behavior', transform: (v) => ({ 0: 'off', 1: 'on', 2: 'previous' }[v] ?? 'previous') },
      121: { capability: 'onoff.gang2', transform: (v) => v === 1 || v === true },
      122: { capability: 'onoff.gang3', transform: (v) => v === 1 || v === true }
      // DP105 (adjustment_mode) and DP141 (mode) are intentionally NOT mapped
      // here: UnifiedLightBase._handleDP() calls safeSetCapabilityValue(mapping
      // .capability, value) unconditionally, with no null check, so a
      // `capability: null` entry throws "Cannot read properties of null
      // (reading 'includes')" on every report. They're handled directly in
      // _handleDP() below instead, bypassing dpMappings entirely.
    };
  }

  /**
   * Races a promise against a timeout so a hang/throw inside super.onNodeInit()
   * (e.g. a ZCL read against a cluster this device doesn't actually have) can
   * never prevent our own capability listeners / magic packet from running below.
   */
  _withTimeout(promise, ms, label) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = this.homey.setTimeout(() => {
        if (settled) { return; }
        settled = true;
        this.error(`[DIMMER-KNOB-SCENE] ${label} timed out after ${ms}ms, continuing anyway`);
        resolve(undefined);
      }, ms);
      promise.then(
        (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
        (err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.error(`[DIMMER-KNOB-SCENE] ${label} failed:`, err.message);
            resolve(undefined);
          }
        }
      );
    });
  }

  async onNodeInit({ zclNode }) {
    this.log('[DIMMER-KNOB-SCENE] onNodeInit start');
    await this.removeCapability('measure_battery').catch(() => {});
    await this.removeCapability('alarm_battery').catch(() => {});
    // This hardware never emits scene/press-event DPs (confirmed by capture:
    // only DP121/122 relay-state DPs fire on a physical press). The button.*
    // maintenance capabilities had no data source and no listener — drop them.
    await this.removeCapability('button.1').catch(() => {});
    await this.removeCapability('button.2').catch(() => {});

    await this._withTimeout(super.onNodeInit({ zclNode }), 15000, 'super.onNodeInit');
    this.log('[DIMMER-KNOB-SCENE] super.onNodeInit settled, continuing with custom setup');

    // Seed last-known gang state from the persisted capability values so the
    // first DP121/122 report after a restart (which just echoes the current
    // state) does not fire a spurious turned_on/off flow trigger.
    this._gangState = {
      gang2: this.getCapabilityValue('onoff.gang2') === true,
      gang3: this.getCapabilityValue('onoff.gang3') === true,
    };

    for (const [dp, cap] of [[121, 'onoff.gang2'], [122, 'onoff.gang3']]) {
      try {
        if (this.hasCapability(cap)) {
          this.registerCapabilityListener(cap, async (value) => {
            await this._sendTuyaDPCommand(dp, value ? 1 : 0, 1);
          });
          this.log(`[DIMMER-KNOB-SCENE] Registered listener for ${cap}`);
        } else {
          this.log(`[DIMMER-KNOB-SCENE] ⚠️ hasCapability(${cap}) = false, skipping listener`);
        }
      } catch (err) {
        this.error(`[DIMMER-KNOB-SCENE] Failed to register listener for ${cap}:`, err.message);
      }
    }

    try {
      if (this.hasCapability('power_on_behavior')) {
        this.registerCapabilityListener('power_on_behavior', async (value) => {
          await this._sendTuyaDPCommand(106, { off: 0, on: 1, previous: 2 }[value] ?? 2, 4);
        });
        this.log('[DIMMER-KNOB-SCENE] Registered listener for power_on_behavior');
      }
    } catch (err) {
      this.error('[DIMMER-KNOB-SCENE] Failed to register listener for power_on_behavior:', err.message);
    }

    this._setupTuyaDPListeners();

    await this._sendMagicPackets();

    // Some _TZE284_* firmwares only report DPs proactively for a while after
    // the magic packet, then go quiet again. Re-send dataQuery periodically
    // so physical button/knob changes keep syncing back to Homey.
    this._dataQueryInterval = this.homey.setInterval(() => {
      this._sendDataQuery().catch(() => {});
    }, 5 * 60 * 1000);

    this.log('[DIMMER-KNOB-SCENE] Ready');
  }

  _getTuyaCluster() {
    const ep = this.zclNode?.endpoints?.[1];
    return ep?.clusters?.tuya || ep?.clusters?.manuSpecificTuya || ep?.clusters?.[61184];
  }

  /**
   * UnifiedLightBase's own _setupTuyaDPMode() attaches
   * tuyaCluster.on('response', (status, transId, dp, dataType, data) => ...)
   * — but TuyaSpecificCluster's onResponse()/onReporting() (see
   * lib/clusters/TuyaSpecificCluster.js) emit a SINGLE payload object
   * `{status, transid, dp, datatype, length, data}`, not five positional
   * args. So that handler's `dp`/`data` params are always undefined — this
   * is exactly what showed up in diagnostics as five consecutive
   * "[AUTO-OPT] TUYA hit: undefined = undefined" lines right after our
   * dataQuery, proving frames DO arrive but get misparsed. Attach our own
   * listeners here with the correct single-object shape.
   */
  _setupTuyaDPListeners() {
    const cluster = this._getTuyaCluster();
    if (!cluster) {
      this.log('[DIMMER-KNOB-SCENE] ⚠️ No Tuya cluster found on endpoint 1, cannot attach DP listeners');
      return;
    }
    const handlePayload = (payload) => {
      if (!payload || payload.dp === undefined) { return; }
      const value = this._parseTuyaValue(payload.data, payload.datatype);
      this.log(`[DIMMER-KNOB-SCENE] Incoming DP${payload.dp} (type ${payload.datatype}) = ${value}`);
      this._handleDP(payload.dp, value);
    };
    cluster.on('response', handlePayload);
    cluster.on('reporting', handlePayload);
    this.log('[DIMMER-KNOB-SCENE] Direct response/reporting DP listeners attached');
  }

  _parseTuyaValue(data, datatype) {
    if (!Buffer.isBuffer(data) || data.length === 0) { return data; }
    switch (datatype) {
      case 0: return data; // raw
      case 1: return data.readUInt8(0) === 1; // bool
      case 3: return data.toString('utf8'); // string
      case 4: return data.readUInt8(0); // enum
      case 2: // value
      case 5: // bitmap
      default:
        if (data.length >= 4) { return data.readUInt32BE(0); }
        if (data.length >= 2) { return data.readUInt16BE(0); }
        return data.readUInt8(0);
    }
  }

  async _sendDataQuery() {
    const cluster = this._getTuyaCluster();
    if (!cluster?.dataQuery) { return; }
    await cluster.dataQuery({}).catch((err) => this.log('[DIMMER-KNOB-SCENE] dataQuery failed:', err.message));
    this.log('[DIMMER-KNOB-SCENE] Re-sent dataQuery');
  }

  /**
   * _TZE284_* TS0601 devices are known to stay silent on DP reports unless
   * primed with a magic-packet MCU version request + dataQuery on connect
   * (Z2M koenkk/zigbee2mqtt#26078). Without this, local/manual changes (e.g.
   * physical button presses, turning the knob) never get pushed back to Homey.
   */
  async _sendMagicPackets() {
    try {
      const cluster = this._getTuyaCluster();
      if (!cluster) {
        this.log('[DIMMER-KNOB-SCENE] ⚠️ No Tuya cluster found on endpoint 1, cannot send magic packet');
        return;
      }
      await cluster.mcuVersionRequest?.({ data: Buffer.from([0x00, 0x00]) }).catch((err) => this.log('[DIMMER-KNOB-SCENE] mcuVersionRequest failed:', err.message));
      await new Promise((resolve) => this.homey.setTimeout(resolve, 200));
      await this._sendDataQuery();
      this.log('[DIMMER-KNOB-SCENE] Sent magic packet + dataQuery');
    } catch (err) {
      this.log('[DIMMER-KNOB-SCENE] Magic packet sequence failed:', err.message);
    }
  }

  onDeleted() {
    if (this._dataQueryInterval) { this.homey.clearInterval(this._dataQueryInterval); }
    if (super.onDeleted) { super.onDeleted(); }
  }

  async _setOnOff(value) {
    this.log(`[DIMMER-KNOB-SCENE] onoff = ${value}`);
    await this._sendTuyaDPCommand(102, value ? 1 : 0, 1);
  }

  async _setDim(value) {
    this.log(`[DIMMER-KNOB-SCENE] dim = ${value}`);
    if (value > 0 && this.getCapabilityValue('onoff') === false) {
      await this._sendTuyaDPCommand(102, 1, 1);
      this.safeSetCapabilityValue('onoff', true);
    } else if (value === 0) {
      await this._sendTuyaDPCommand(102, 0, 1);
      this.safeSetCapabilityValue('onoff', false);
      return;
    }
    const dpValue = Math.round(value * 1000);
    await this._sendTuyaDPCommand(103, dpValue, 2);
  }

  async _setColorTemperature(value) {
    this.log(`[DIMMER-KNOB-SCENE] light_temperature = ${value}`);
    // Invert to match Tuya's raw 0=cold..1000=warm DP scale (see dpMappings comment on DP107)
    const dpValue = Math.round((1 - value) * 1000);
    await this._sendTuyaDPCommand(107, dpValue, 2);
  }

  _handleDP(dpId, rawValue) {
    const dp = parseInt(dpId, 10);

    // DP121 = bottom-left relay (onoff.gang2), DP122 = bottom-right (onoff.gang3).
    // This _TZE284_tgeqdjgk firmware has cross-talk: pressing one bottom button
    // makes it also emit a spurious burst on the OTHER button's DP ~100-150ms
    // later (often a rapid true/false/true). A real press is a single clean
    // report with no recent change on the other gang. So: ignore a gang report
    // that lands within the cross-talk window of the other gang's last real
    // change, and debounce what's left before touching the capability / firing
    // the flow trigger (Homey has no auto cards for onoff.gang* sub-caps).
    if (dp === 121 || dp === 122) {
      const key = dp === 121 ? 'gang2' : 'gang3';
      const other = dp === 121 ? 'gang3' : 'gang2';
      const cap = dp === 121 ? 'onoff.gang2' : 'onoff.gang3';
      const now = Date.now();
      const BURST_WINDOW_MS = 500;   // a real press is 1 clean report; >1 in here = chatter
      const CROSSTALK_MS = 600;      // ignore a report this soon after the OTHER gang was active
      const SETTLE_MS = 300;

      this._gangActivity = this._gangActivity || {};
      this._gangState = this._gangState || {};
      this._gangTimers = this._gangTimers || {};
      this._gangPending = this._gangPending || {};
      this._gangReports = this._gangReports || { gang2: [], gang3: [] };

      const arr = this._gangReports[key];
      arr.push(now);
      while (arr.length && now - arr[0] > BURST_WINDOW_MS) { arr.shift(); }

      // 1) This _TZE284_tgeqdjgk firmware, on a real press of one bottom button,
      //    also emits a spurious burst on the OTHER button's DP — a rapid
      //    true/false/true. A physical press is always a single clean report, so
      //    >1 report inside BURST_WINDOW_MS = cross-talk chatter: drop it, cancel
      //    any pending fire, hold the last real value.
      if (arr.length >= 2) {
        this.log(`[DIMMER-KNOB-SCENE] ${key} burst (${arr.length}/${now - arr[0]}ms) — cross-talk, holding ${this._gangState[key] === true}`);
        if (this._gangTimers[key]) { this.homey.clearTimeout(this._gangTimers[key]); this._gangTimers[key] = null; }
        this.setCapabilityValue(cap, this._gangState[key] === true).catch(() => {});
        return;
      }

      // 2) A lone report that lands right after the other gang was active is also
      //    cross-talk (the accompanying single-shot variant).
      if (this._gangActivity[other] && (now - this._gangActivity[other]) < CROSSTALK_MS) {
        this.log(`[DIMMER-KNOB-SCENE] ${key} report ignored (cross-talk from ${other})`);
        this.setCapabilityValue(cap, this._gangState[key] === true).catch(() => {});
        return;
      }
      this._gangActivity[key] = now; // this gang is active now — arms its cross-talk window

      const on = rawValue === true || rawValue === 1 || rawValue === '1'
        || (Buffer.isBuffer(rawValue) && rawValue.length > 0 && rawValue[rawValue.length - 1] === 1);

      this._gangPending[key] = on;
      if (this._gangTimers[key]) { this.homey.clearTimeout(this._gangTimers[key]); }
      this._gangTimers[key] = this.homey.setTimeout(() => {
        this._gangTimers[key] = null;
        // If a burst formed while we waited, the burst branch already handled it.
        if (this._gangReports[key].length >= 2) { return; }
        const settled = this._gangPending[key];
        if (this._gangState[key] === settled) { return; }
        this._gangState[key] = settled;
        this._gangActivity[key] = Date.now(); // real change — (re)open the cross-talk window
        this.setCapabilityValue(cap, settled).catch(() => {});
        const id = `dimmer_knob_scene_switch_${key}_turned_${settled ? 'on' : 'off'}`;
        this.log(`[DIMMER-KNOB-SCENE] ${key} settled ${settled} → firing ${id}`);
        try {
          this.homey.flow.getDeviceTriggerCard(id).trigger(this, {}, {})
            .catch((e) => this.error(`[DIMMER-KNOB-SCENE] ${id}:`, e.message));
        } catch (e) { this.error(`[DIMMER-KNOB-SCENE] trigger ${id} unavailable:`, e.message); }
      }, SETTLE_MS);
      return;
    }

    super._handleDP(dpId, rawValue);

    if (dpId === 131 || dpId === 132) {
      this.log(`[DIMMER-KNOB-SCENE] switch_mode_l${dpId === 131 ? 1 : 2} = ${rawValue}`);
    } else if (dpId === 105) {
      this.log(`[DIMMER-KNOB-SCENE] adjustment_mode = ${rawValue}`);
    } else if (dpId === 141) {
      this.log(`[DIMMER-KNOB-SCENE] mode = ${rawValue}`);
    } else if (dpId === 107) {
      // Same 0-1 scale as the `dim`/light_temperature capability (0=cold, 1=warm)
      const colorTemp = Math.round((1 - Math.max(0, Math.min(1000, rawValue)) / 1000) * 100) / 100;
      if (colorTemp !== this._lastColorTemp) {
        this._lastColorTemp = colorTemp;
        const card = this.homey.flow.getDeviceTriggerCard('dimmer_knob_scene_switch_color_temperature_changed');
        if (card) {
          card.trigger(this, { color_temperature: colorTemp }, {}).catch(this.error);
        }
      }
    }
  }

  async onSettings({ oldSettings, newSettings, changedKeys }) {
    if (super.onSettings) { await super.onSettings({ oldSettings, newSettings, changedKeys }).catch(() => {}); }
    if (changedKeys.includes('switch_mode_l1')) {
      await this._sendTuyaDPCommand(131, newSettings.switch_mode_l1 === 'scene' ? 1 : 0, 4);
    }
    if (changedKeys.includes('switch_mode_l2')) {
      await this._sendTuyaDPCommand(132, newSettings.switch_mode_l2 === 'scene' ? 1 : 0, 4);
    }
  }
}

module.exports = DimmerKnobSceneSwitchDevice;
