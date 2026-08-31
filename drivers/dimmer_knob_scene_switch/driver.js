'use strict';

const { ZigBeeDriver } = require('homey-zigbeedriver');

const P = 'dimmer_knob_scene_switch';
// gang2 = bottom-left button, gang3 = bottom-right button (see device.js dpMappings)
const GANGS = [
  { key: 'gang2', cap: 'onoff.gang2' },
  { key: 'gang3', cap: 'onoff.gang3' },
];

class DimmerKnobSceneSwitchDriver extends ZigBeeDriver {
  async onInit() {
    await super.onInit();
    if (this._flowCardsRegistered) { return; }
    this._flowCardsRegistered = true;
    this._registerFlowCards();
    this.log('DimmerKnobSceneSwitchDriver initialized');
  }

  _card(id, type) {
    try {
      if (type === 'trigger') { return this.homey.flow.getDeviceTriggerCard(id); }
      if (type === 'condition') { return this.homey.flow.getConditionCard(id); }
      return this.homey.flow.getActionCard(id);
    } catch (err) {
      this.error(`Flow card ${id} (${type}): ${err.message}`);
      return null;
    }
  }

  _registerFlowCards() {
    for (const { key, cap } of GANGS) {
      // Triggers only need to exist so the device can fire them; no run listener.
      this._card(`${P}_${key}_turned_on`, 'trigger');
      this._card(`${P}_${key}_turned_off`, 'trigger');

      const cond = this._card(`${P}_${key}_is_on`, 'condition');
      if (cond) {
        cond.registerRunListener(async (args) =>
          !!args.device && args.device.getCapabilityValue(cap) === true);
      }

      const setGang = async (device, value) => {
        // Drives the registered onoff.gang* listener (sends DP121/122) and
        // reflects the value immediately; the device echoes it back too.
        await device.triggerCapabilityListener(cap, value);
        await device.setCapabilityValue(cap, value).catch(() => {});
      };

      const on = this._card(`${P}_${key}_turn_on`, 'action');
      if (on) {
        on.registerRunListener(async (args) => {
          if (!args.device) { return false; }
          await setGang(args.device, true);
          return true;
        });
      }
      const off = this._card(`${P}_${key}_turn_off`, 'action');
      if (off) {
        off.registerRunListener(async (args) => {
          if (!args.device) { return false; }
          await setGang(args.device, false);
          return true;
        });
      }
      const toggle = this._card(`${P}_${key}_toggle`, 'action');
      if (toggle) {
        toggle.registerRunListener(async (args) => {
          if (!args.device) { return false; }
          await setGang(args.device, !(args.device.getCapabilityValue(cap) === true));
          return true;
        });
      }
    }

    this._card(`${P}_color_temperature_changed`, 'trigger');
  }
}

module.exports = DimmerKnobSceneSwitchDriver;
