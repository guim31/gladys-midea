# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.5.0] - 2026-12-05

### Added

- Heat pump water heaters (Midea appliance type `0xCD`, the "RSJ…" hot water tanks such as the 280 L units, issue #23): on/off, mode (the modes the unit announces), hot water setpoint within the unit's limits, water, tank top and bottom and air intake temperatures, heating, compressor and electric heater, error code. The "Unit error" trigger and the diagnostic reports cover them too. Ported from midea-local, without the hardware: feedback welcome.

## [1.4.0] - 2026-11-18

### Fixed

- SmartHome (MSmartHome) accounts of another region are asked on their own server, as the app does: such an account was refused with "Account or password incorrect" (3102). Thanks to midea-local for finding the routing.

### Changed

- The diagnostic reports give the cloud server asked (host name only) next to each cloud's answer.

## [1.3.2] - 2026-11-16

### Changed

- "Search for air conditioners" is shown in red when no unit answers (no key, unreachable or none found).
- The diagnostic reports of a V3 unit without a key give each cloud's answer (e.g. a refused password), as the logs do.

## [1.3.1] - 2026-10-22

### Security

- Rebuilt on Node.js 24.22.1, the October 2026 security release (remote code
  execution in the Brotli decoder, CVE-2026-111497; TLS hostname and DNS
  fixes).

## [1.3.0] - 2026-10-20

### Fixed

- V3 units set up in the SmartHome / MSmartHome app (Comfee and other brands)
  get their key: the integration now also speaks the SmartHome cloud, and tries
  it after NetHome Plus (or first, with the new "Cloud app" setting). The own
  account fields serve the chosen app; an own account is now tried on both
  clouds (its e-mail and hashed password are sent to both), then the public
  accounts.

## [1.2.0] - 2026-10-19

### Added

- Actions "Diagnostic of the units" and "Test a unit" (Configuration tab,
  read-only): a text report to paste into a GitHub issue, with the
  configuration, the discovery, each unit's protocol, keys, last answer and
  last error, and, for the test, every query of the unit with its raw answer
  and decoding. A typed address of an appliance not supported yet gets its
  discovery answer. Tokens, keys and passwords are never shown; ids, serial
  numbers and local addresses are masked unless asked.
- Widget "Midea unit" (key `climate`, formerly "Air conditioner"): a heat pump
  view beside the air conditioner's, chosen from the kind of the unit. It shows
  zone 1's setpoint, tank and outdoor temperatures, what runs (each zone, hot
  water, compressor, defrosting, backup heater), the power draw and the COP
  since the counters started; buttons for zone 1 on/off and setpoint, and a
  form for the mode, the hot water, its setpoint and eco mode (the zone and
  the hot water in one frame).
- Dehumidifiers (Midea appliance type `0xA1`: Midea, Comfee, Inventor...),
  ported from midea-local: one Gladys device per unit with on/off, mode,
  fan speed and target humidity (selection lists, as on the Tuya
  integration), humidity, temperature, water tank level and tank full, child
  lock, ionizer, swing and the drain pump when the unit has one. The "Filter
  needs cleaning" trigger covers them; `scripts/probe.mjs --host` reads them.

## [1.1.0] - 2026-10-19

### Added

- Air-to-water heat pumps (Midea appliance type `0xC3`, "Heat Pump Wi-Fi
  Controller" such as the 171H120F), ported from midea-local: one Gladys device
  per heat pump with the mode and setpoint of each heating zone (thermostat),
  domestic hot water on/off and setpoint (water heater), tank, outdoor, water
  inlet and outlet temperatures, eco and silent modes, power draw and energy
  consumed. Setpoints stay within the limits the unit announces; the "Unit
  error" trigger covers heat pumps too (guim31/gladys-midea#5).
- Heat pumps, beyond the Home Assistant integration's controls: operating
  state of each zone, hot water heating, compressor, defrosting and backup
  electric heater, water flow and pressure, compressor run time, heat
  produced (for the COP), weather curve of each zone, super silent mode, and
  the error code as the controller shows it (E8, P1...).
- Trigger "Unit error": new variable `error_display`, the code the unit
  shows.
- Setting "Token and key typed by hand": the token and key of a V3 unit the
  Midea cloud gives no key for, as Home Assistant's Midea AC LAN keeps them.
- `scripts/probe.mjs --host` reads a heat pump too, and takes a V3 token and
  key from `MIDEA_TOKEN` and `MIDEA_KEY`.

### Changed

- The search report counts "Midea units" rather than air conditioners.
- The search no longer reports dehumidifiers (0xA1) as "not supported".

## [1.0.1] - 2026-10-13

### Added

- Local control of Midea air conditioners (appliance type `0xAC`) and of the
  units of related brands set up in the SmartHome / MSmartHome, NetHome Plus,
  Midea Air, Toshiba AC NA or Arctic King apps, over the Midea LAN protocol
  (V2 and V3).
- One Gladys device per unit: on/off, mode, setpoint (by half degrees), fan
  speed, vertical and horizontal swing, indoor and outdoor temperature, indoor
  humidity, eco, turbo and sleep modes, power draw and energy consumed — only
  the features and the options the unit announces.
- Automatic discovery through the Gladys core (mediated UDP broadcast on ports
  6445 and 20086), typed IP addresses for the units it does not find, and a
  "Search for air conditioners" action that lists every unit and its state.
- The key of the V3 units is fetched once from the Midea cloud (public
  NetHome Plus accounts by region, or your own account), kept in `/data`, and
  fetched again when the unit is paired again; everything else is local.
- The units are read by the integration itself every 30 seconds by default
  (15 s to 5 min), only the changes are sent to Gladys, with a reminder every
  6 hours.
- Scene triggers "Filter needs cleaning" and "Unit error" (with the error
  code), and a scene action "Run the air conditioner" that sets mode, setpoint
  and fan in one command.
- A dashboard widget "Air conditioner": room, setpoint and outdoor
  temperature, mode, fan, filter and error code, with on/off, setpoint and
  "Mode and fan" buttons.
- Names, messages and documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-midea/compare/v1.5.0...HEAD
[1.5.0]: https://github.com/guim31/gladys-midea/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/guim31/gladys-midea/compare/v1.3.2...v1.4.0
[1.3.2]: https://github.com/guim31/gladys-midea/compare/v1.3.1...v1.3.2
[1.3.1]: https://github.com/guim31/gladys-midea/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/guim31/gladys-midea/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/guim31/gladys-midea/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/guim31/gladys-midea/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/guim31/gladys-midea/releases/tag/v1.0.1
