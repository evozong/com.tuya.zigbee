# Tuyaniverse

<!-- Manually maintained -->

[![Version](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fevozong%2Fcom.tuya.zigbee%2Fmain%2Fapp.json&query=%24.version&label=version&color=blue)](https://homey.app/a/com.evozong.tuya.zigbee/)
[![SDK](https://img.shields.io/badge/SDK-3-orange)](https://apps.developer.homey.app/)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)

Local Zigbee control for Tuya (and white-label) devices on Homey Pro — switches, sensors,
lights, thermostats, covers, valves. No cloud required.

**What it does:**
- Talks to devices on your Homey Zigbee mesh (Tuya DP `0xEF00` and standard ZCL)
- Case-insensitive fingerprint matching so pairing is reliable across OEM variants
- Battery curves by chemistry (no linear `%` guesses)
- Flow cards for physical buttons, sensors, and actuators

---

## Installation

| Method | Link |
|--------|------|
| **Test Version** | [Install Test Version](https://homey.app/a/com.evozong.tuya.zigbee/test/) |
| **From source** | `git clone` this repo, then `homey app install` |

---

## Key features

### Pairing & recognition
- Fingerprints stored in multiple case forms (Homey core matching is case-sensitive)
- Runtime caseless matcher + `manufacturerName` + `productId` pairing discipline

### Buttons
- Physical and virtual presses with debounce / anti-spam
- Flow cards for single / double / long / triple where the hardware supports it

### Battery
- Non-linear curves by chemistry — no fabricated percentages

---

## Community & support

- **Issues**: [GitHub Issues](https://github.com/evozong/com.tuya.zigbee/issues)

## License & attribution

MIT — see [LICENSE](LICENSE) and [NOTICE](NOTICE).

Forked from [dlnraja/com.tuya.zigbee](https://github.com/dlnraja/com.tuya.zigbee) v9.0.626,
which is itself a fork of the original
[JohanBendz/com.tuya.zigbee](https://github.com/JohanBendz/com.tuya.zigbee).
Fingerprint and datapoint facts are cross-checked against public Zigbee sources
(Zigbee2MQTT, ZHA, deCONZ); app code is this project's.
