// -----------------------------------------------------------------------------
// Heat pump water heaters (appliance 0xCD: "RSJ..." tanks such as the 280 L
// units), ported from midea-local `devices/cd` (MIT) and the Midea Lua
// plugins it follows (T_0000_CD_3.lua, T_0000_CD_RSJRAC01_2023070401.lua).
// Only what the integration uses: the general state (query and notify2,
// body type 0x01) and the general control (set, body type 0x01). Schedules,
// disinfection, vacation and the B0/B1 function flags are left to the app.
//
// The framing is the heat pump's (src/midea/c3.js): no message id, no CRC-8,
// a body type byte first, the message protocol of the appliance answer.
//
// Two temperature encodings exist: the older tanks send `2 × °C + 30`, the
// newer ones (RSJRAC01...) plain °C, and some newer ones mix them (cdFormat).
// midea-local picks the format by model and takes the older one for every
// model it does not list; here a model it lists keeps its choice, any other
// one is recognised from its own frame.
// -----------------------------------------------------------------------------

import { MESSAGE_TYPE, buildC3Frame } from './c3.js';
import { APPLIANCE, checksum } from './frame.js';

export const CD_BODY = { GENERAL: 0x01 };

/** Mode codes of the older units (midea-local `_modes`). */
export const LEGACY_MODES = { 1: 'energy_save', 2: 'standard', 3: 'dual', 4: 'smart' };

/** Mode codes of the units with the extended status (midea-local `_extended_modes`). */
export const EXTENDED_MODES = {
  1: 'energy_save',
  2: 'hybrid',
  3: 'e_heater',
  4: 'smart',
  5: 'heat_pump',
  9: 'boost',
  10: 'silent',
};

// midea-local's model lists (devices/cd/__init__.py).
const NEW_PROTOCOL_MODELS = new Set(['RSJRAC01', 'RSJRAC06', 'RSJRAC07', '2530001N']);
// New-protocol models whose tank temperature still comes in the older
// encoding and whose outdoor temperature in °F.
const FORCED_TEMPERATURE_MODELS = new Set(['RSJRAC06', 'RSJRAC07', '2530001N']);

// Status offsets past the first 35 bytes (midea-local STATUS_*_INDEX).
const EXTENDED_SUPPORT_INDICES = [53, 54, 55, 57, 58, 59, 60, 66];
const CAPABILITY_FLAGS_INDEX = 66;
const NEW_BODY_LENGTH = 35;

// midea-local's defaults for a set without a valid echoed hysteresis.
const TR_VALUE = { MIN: 2, MAX: 6, DEFAULT: 5 };

const options = (extra) => ({ appliance: APPLIANCE.WATER_HEATER, ...extra });
const bit = (byte, mask) => (byte & mask) !== 0;

/** The appliance query: its answer gives the message protocol version. */
export function getCdApplianceCommand() {
  return buildC3Frame(MESSAGE_TYPE.QUERY_APPLIANCE, new Array(19).fill(0), options());
}

/** Query the general state (query type 0x01). */
export function getCdQueryCommand(extra) {
  return buildC3Frame(MESSAGE_TYPE.QUERY, [CD_BODY.GENERAL, 0x01], options(extra));
}

/**
 * The general control: power, mode and setpoint at once, in the 25-byte body
 * midea-local sends since its issue 468 (the historical 8-byte body leaves
 * the newer tanks with a setpoint stuck at 0 until a power cycle).
 * @param {object} settings
 * @param {boolean} settings.power
 * @param {number} settings.mode mode code, 0 for none
 * @param {number} settings.target setpoint in °C
 * @param {'old'|'new'} settings.encoding the unit's (cdFormat)
 * @param {number} [settings.trValue] hysteresis the unit echoed (2 to 6)
 * @param {number} [settings.maxTemperature] the unit's setpoint limit in °C (tsMax)
 * @param {object} [extra] buildC3Frame options (protocol)
 */
export function setCdCommand(settings, extra) {
  const target =
    settings.encoding === 'old'
      ? Math.round(settings.target * 2 + 30)
      : Math.round(settings.target);
  const tr =
    Number.isInteger(settings.trValue) &&
    settings.trValue >= TR_VALUE.MIN &&
    settings.trValue <= TR_VALUE.MAX
      ? settings.trValue
      : TR_VALUE.DEFAULT;
  return buildC3Frame(
    MESSAGE_TYPE.SET,
    [
      CD_BODY.GENERAL,
      0x01,
      settings.power ? 0x01 : 0x00,
      settings.mode & 0xff,
      target & 0xff,
      tr,
      // openPTC, ptcTemp and the flags byte: cleared, as midea-local sends
      // them (it keeps only the hysteresis of an echo: an echoed openPTC = 1
      // must not be replayed). The Lua plugin also sends the mute bit here:
      // a command may thus end a mute set in the app, as with midea-local.
      0x00,
      0x00,
      0x00,
      // Vacation days, dates and vacation setpoint: not used.
      ...new Array(13).fill(0),
      // timer_type, tsMax (written as midea-local does, in °C), dr_switch.
      0x00,
      Math.trunc(settings.maxTemperature ?? 65) & 0xff,
      0x00,
    ],
    options(extra),
  );
}

/**
 * The general state body (body type first, as the Lua plugins index it):
 * raw temperature bytes plus flags. `celsius()` turns the raw bytes into
 * degrees once the encoding is known.
 * @param {Buffer} body
 */
export function parseCdState(body) {
  if (body.length < 30) {
    throw new Error(`water heater state too short (${body.length} bytes)`);
  }
  const at = (index) => (body.length > index ? body[index] : null);
  let mode = 0;
  if (bit(body[2], 0x02)) mode = 1;
  else if (bit(body[2], 0x04)) mode = 2;
  else if (bit(body[2], 0x08)) mode = 3;
  const smartFlag = bit(body[28], 0x20);
  if (smartFlag) mode = 4;
  if (!smartFlag && mode === 0 && body[29] === 0x04) mode = 4;
  const extended = EXTENDED_SUPPORT_INDICES.some((index) => (at(index) ?? 0) > 0);
  const extendedFlags = extended ? (at(52) ?? 0) : 0;
  if (mode === 0) {
    if (extendedFlags & 0x04) mode = 5;
    else if (extendedFlags & 0x08) mode = 4;
    else if (extendedFlags & 0x10) mode = 9;
    else if (extendedFlags & 0x20) mode = 10;
  }
  const long = body.length > NEW_BODY_LENGTH;
  const vacation = long && bit(body[35], 0x01);
  const capabilities = at(CAPABILITY_FLAGS_INDEX);
  const capability = (mask) => (capabilities === null ? null : bit(capabilities, mask));
  const support = (index) => (at(index) === null ? null : at(index) === 0x01);
  return {
    power: bit(body[2], 0x01),
    mode,
    vacation,
    fahrenheit: long && bit(body[35], 0x80),
    raw: {
      target: body[3],
      current: body[4],
      top: body[5],
      bottom: body[6],
      condenser: body[7],
      outdoor: body[8],
      compressor: body[9],
      max: body[10],
      min: body[11],
    },
    errorCode: body[20],
    bottomHeater: bit(body[27], 0x01),
    topHeater: bit(body[27], 0x02),
    waterPump: bit(body[27], 0x04),
    compressorOn: bit(body[27], 0x08),
    electricHeaterSupport: bit(body[28], 0x01),
    extended,
    supportHeatPumpMode: support(53),
    supportSmartMode: support(54),
    supportBoostMode: capability(0x01),
    supportSilentMode: capability(0x02),
    supportElectricMode: capability(0x08),
  };
}

/**
 * The temperature format a state shows: `{ encoding, forced }`. `encoding`
 * is midea-local's choice for the models it lists, otherwise read from the
 * frame (a limit of 100 or more can only be `2 × °C + 30`); `forced` marks
 * the new-protocol units that still send the tank temperature in the older
 * encoding and the outdoor one in °F (midea-local's RSJRAC06 and RSJRAC07,
 * seen in its real captures): their tank temperature reads 100 or more from
 * 35 °C on, which no plain °C tank reaches. A unit displaying °F sends °F
 * bytes that tell nothing of its °C encoding: `encoding` null. Null while the
 * frame cannot tell (limits still at 0 at start-up). One state may not tell
 * everything (a forced tank below 35 °C): mergeFormat() keeps what earlier
 * states told.
 * @param {string} model
 * @param {object} state a parseCdState() result
 */
export function cdFormat(model, state) {
  if (NEW_PROTOCOL_MODELS.has(model)) {
    return { encoding: 'new', forced: FORCED_TEMPERATURE_MODELS.has(model) };
  }
  if (state.fahrenheit) {
    return { encoding: null, forced: false };
  }
  const { max, min, target, current } = state.raw;
  if (Math.max(max, min, target) >= 100) {
    return { encoding: 'old', forced: false };
  }
  if (max === 0) {
    return null;
  }
  return { encoding: 'new', forced: current >= 100 };
}

/**
 * The format known after one more state: the first encoding a state tells
 * is kept, and a unit once seen forced stays forced.
 * @param {{ encoding: string|null, forced: boolean }|null} previous
 * @param {{ encoding: string|null, forced: boolean }|null} next cdFormat()
 */
export function mergeFormat(previous, next) {
  // Once known, the encoding of a unit never changes: a stray frame cannot flip it.
  const encoding = previous?.encoding ?? next?.encoding ?? null;
  const forced =
    encoding === 'new' &&
    (Boolean(next?.forced) || (previous?.encoding === 'new' && Boolean(previous?.forced)));
  return { encoding, forced };
}

const fromFahrenheit = (value) => Math.round(((value - 32) * 5 * 10) / 9) / 10;
const fromOld = (value) => (value - 30) / 2;
// A plain °C byte above 127 can only be a frost: two's complement.
const signed = (value) => (value > 127 ? value - 256 : value);

/**
 * Degrees Celsius of every temperature of a state. Like midea-local, except
 * that the older encoding keeps its half degrees and applies to the tank top
 * and bottom too, as the older Lua plugin does, and that a plain outdoor
 * byte above 127 is read as negative.
 * @param {object} state a parseCdState() result
 * @param {{ encoding: 'old'|'new', forced: boolean }} format cdFormat()
 */
export function celsius(state, format) {
  const old = format.encoding === 'old';
  const convert = (value, { forceOld = false, forceFahrenheit = false } = {}) => {
    if (state.fahrenheit || forceFahrenheit) {
      return fromFahrenheit(value);
    }
    return old || forceOld ? fromOld(value) : value;
  };
  const { raw } = state;
  return {
    target: convert(raw.target),
    current: convert(raw.current, { forceOld: format.forced }),
    top: convert(raw.top),
    bottom: convert(raw.bottom),
    outdoor:
      !old && !state.fahrenheit && !format.forced
        ? signed(raw.outdoor)
        : convert(raw.outdoor, { forceFahrenheit: format.forced }),
    max: convert(raw.max),
    min: convert(raw.min),
  };
}

/** The mode table of a unit: the extended one once its status says so. */
export const cdModeTable = (extended) => (extended ? EXTENDED_MODES : LEGACY_MODES);

/**
 * The modes a user may pick, as midea-local offers them (`preset_modes`).
 * @param {object} state a parseCdState() result
 * @returns {Array<[string, number]>} [name, code]
 */
export function selectableModes(state) {
  if (!state.extended) {
    return Object.entries(LEGACY_MODES).map(([code, name]) => [name, Number(code)]);
  }
  const names = ['energy_save', 'hybrid'];
  if (state.supportElectricMode !== false) names.push('e_heater');
  if (state.supportSmartMode !== false) names.push('smart');
  if (state.supportHeatPumpMode) names.push('heat_pump');
  if (state.supportBoostMode) names.push('boost');
  if (state.supportSilentMode) names.push('silent');
  return names.map((name) => [
    name,
    Number(Object.keys(EXTENDED_MODES).find((code) => EXTENDED_MODES[code] === name)),
  ]);
}

/**
 * Check a CD frame and decode it: `{ kind, messageType, protocol, ... }`,
 * kind `appliance`, `state` (query or notify2 general body), `set` (the echo
 * of a general control: only its hysteresis is kept, as midea-local does) or
 * `other`.
 * @param {Buffer} frame
 */
export function decodeCdResponse(frame) {
  if (frame.length < 11 || frame[0] !== 0xaa) {
    throw new Error(`invalid frame: ${frame.toString('hex')}`);
  }
  if (checksum(frame.subarray(1, frame.length - 1)) !== frame[frame.length - 1]) {
    throw new Error(`frame checksum mismatch: ${frame.toString('hex')}`);
  }
  if (frame[2] !== APPLIANCE.WATER_HEATER) {
    throw new Error(`frame of appliance 0x${frame[2].toString(16)}, expected 0xcd`);
  }
  const messageType = frame[9];
  const protocol = frame[8];
  const base = { messageType, protocol };
  if (messageType === MESSAGE_TYPE.QUERY_APPLIANCE) {
    return { kind: 'appliance', ...base };
  }
  const body = frame.subarray(10, frame.length - 1);
  if (body[0] === CD_BODY.GENERAL) {
    if ([MESSAGE_TYPE.QUERY, MESSAGE_TYPE.NOTIFY2].includes(messageType)) {
      return { kind: 'state', ...base, state: parseCdState(body) };
    }
    if (messageType === MESSAGE_TYPE.SET && body.length > 5) {
      return { kind: 'set', ...base, trValue: body[5] };
    }
  }
  return { kind: 'other', ...base, bodyType: body[0] };
}

/** Whether a frame is a general state (the answer to a query, or pushed). */
export const isCdState = (frame) =>
  frame[2] === APPLIANCE.WATER_HEATER &&
  [MESSAGE_TYPE.QUERY, MESSAGE_TYPE.NOTIFY2].includes(frame[9]) &&
  frame[10] === CD_BODY.GENERAL;

/** Whether a frame answers a general control. */
export const isCdSetAnswer = (frame) =>
  frame[2] === APPLIANCE.WATER_HEATER &&
  frame[9] === MESSAGE_TYPE.SET &&
  frame[10] === CD_BODY.GENERAL;

export const isCdApplianceAnswer = (frame) =>
  frame[2] === APPLIANCE.WATER_HEATER && frame[9] === MESSAGE_TYPE.QUERY_APPLIANCE;
