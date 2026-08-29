'use strict';

const { ZigBeeDriver } = require('homey-zigbeedriver');

class DimmerKnobSceneSwitchDriver extends ZigBeeDriver {
  async onInit() {
    await super.onInit();
    if (this._flowCardsRegistered) { return; }
    this._flowCardsRegistered = true;
    this._registerFlowCards();
    this.log('DimmerKnobSceneSwitchDriver initialized');
  }

  _registerFlowCards() {
    try {
      const card = this.homey.flow.getDeviceTriggerCard('dimmer_knob_scene_switch_button_pressed');
      if (card) {
        card.registerRunListener(async (args, state) => {
          if (!args.device) { return false; }
          if (args.button && state.button && String(args.button) !== String(state.button)) { return false; }
          if (args.press && state.press && String(args.press) !== String(state.press)) { return false; }
          return true;
        });
      }
    } catch (err) {
      this.error(`Trigger dimmer_knob_scene_switch_button_pressed: ${err.message}`);
    }
  }
}

module.exports = DimmerKnobSceneSwitchDriver;
