// -----------------------------------------------------------------------------
// The Gladys device of a Midea heat pump water heater (appliance 0xCD: the
// "RSJ..." hot water tanks with a heat pump on top): its features, the values
// of its states, and the translation of a Gladys command into the unit's
// settings.
//
// The tank is a Gladys water heater (on/off, setpoint within the limits the
// unit announces, heating); its operating modes are Midea's own (energy
// saving, hybrid, electric heater...), which Gladys' WATER_HEATER_MODE does
// not cover, hence a `text/select` with fixed string values, as for the
// dehumidifier. Disinfection, vacation and schedules are left to the app.
//
// Feature keys and option values are part of what users store: never rename.
// -----------------------------------------------------------------------------

import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { cdFormat, cdModeTable, celsius, mergeFormat, selectableModes } from './midea/cd.js';

export const WATER_HEATER_TYPE = 'water-heater';

export const WH_KEYS = {
  POWER: 'power',
  MODE: 'mode',
  TARGET_TEMPERATURE: 'target-temperature',
  WATER_TEMPERATURE: 'water-temperature',
  TANK_TOP: 'tank-top-temperature',
  TANK_BOTTOM: 'tank-bottom-temperature',
  OUTDOOR_TEMPERATURE: 'outdoor-temperature',
  HEATING: 'heating',
  COMPRESSOR: 'compressor',
  ELECTRIC_HEATER: 'electric-heater',
  ERROR: 'error-code',
};

// The option values Gladys stores, from midea-local's mode names.
const MODE_VALUES = {
  energy_save: 'energy-save',
  standard: 'standard',
  dual: 'dual',
  smart: 'smart',
  hybrid: 'hybrid',
  e_heater: 'electric-heater',
  heat_pump: 'heat-pump',
  boost: 'boost',
  silent: 'silent',
};

// midea-local's fallback limits when the unit announces none.
const DEFAULT_LIMITS = { min: 35, max: 65 };

// Names, one table per language. German says "du", Spanish "usted".
export const WH_NAMES = {
  en: {
    device: 'Heat pump water heater',
    power: 'On/off',
    mode: 'Mode',
    'target-temperature': 'Hot water setpoint',
    'water-temperature': 'Water temperature',
    'tank-top-temperature': 'Tank top temperature',
    'tank-bottom-temperature': 'Tank bottom temperature',
    'outdoor-temperature': 'Air intake temperature',
    heating: 'Heating',
    compressor: 'Compressor',
    'electric-heater': 'Electric heater',
    'error-code': 'Error code',
    'no-error': 'No error',
    'energy-save': 'Energy saving',
    standard: 'Standard',
    dual: 'Dual heating',
    smart: 'Smart',
    hybrid: 'Hybrid',
    'heat-pump': 'Heat pump only',
    boost: 'Boost',
    silent: 'Silent',
  },
  fr: {
    device: 'Chauffe-eau thermodynamique',
    power: 'Marche/arrêt',
    mode: 'Mode',
    'target-temperature': "Consigne d'eau chaude",
    'water-temperature': "Température de l'eau",
    'tank-top-temperature': 'Température en haut du ballon',
    'tank-bottom-temperature': 'Température en bas du ballon',
    'outdoor-temperature': "Température de l'air aspiré",
    heating: 'Chauffe',
    compressor: 'Compresseur',
    'electric-heater': 'Résistance électrique',
    'error-code': "Code d'erreur",
    'no-error': 'Aucune erreur',
    'energy-save': "Économie d'énergie",
    standard: 'Standard',
    dual: 'Chauffe mixte',
    smart: 'Intelligent',
    hybrid: 'Hybride',
    'heat-pump': 'Pompe à chaleur seule',
    boost: 'Boost',
    silent: 'Silencieux',
  },
  de: {
    device: 'Wärmepumpen-Warmwasserspeicher',
    power: 'Ein/Aus',
    mode: 'Modus',
    'target-temperature': 'Warmwasser-Sollwert',
    'water-temperature': 'Wassertemperatur',
    'tank-top-temperature': 'Temperatur oben im Speicher',
    'tank-bottom-temperature': 'Temperatur unten im Speicher',
    'outdoor-temperature': 'Ansauglufttemperatur',
    heating: 'Heizen',
    compressor: 'Verdichter',
    'electric-heater': 'Heizstab',
    'error-code': 'Fehlercode',
    'no-error': 'Kein Fehler',
    'energy-save': 'Energiesparen',
    standard: 'Standard',
    dual: 'Mischbetrieb',
    smart: 'Smart',
    hybrid: 'Hybrid',
    'heat-pump': 'Nur Wärmepumpe',
    boost: 'Boost',
    silent: 'Leise',
  },
  es: {
    device: 'Termo con bomba de calor',
    power: 'Encendido/apagado',
    mode: 'Modo',
    'target-temperature': 'Consigna de agua caliente',
    'water-temperature': 'Temperatura del agua',
    'tank-top-temperature': 'Temperatura superior del depósito',
    'tank-bottom-temperature': 'Temperatura inferior del depósito',
    'outdoor-temperature': 'Temperatura del aire aspirado',
    heating: 'Calentando',
    compressor: 'Compresor',
    'electric-heater': 'Resistencia eléctrica',
    'error-code': 'Código de error',
    'no-error': 'Sin error',
    'energy-save': 'Ahorro de energía',
    standard: 'Estándar',
    dual: 'Calentamiento mixto',
    smart: 'Inteligente',
    hybrid: 'Híbrido',
    'heat-pump': 'Solo bomba de calor',
    boost: 'Boost',
    silent: 'Silencioso',
  },
};

/**
 * What the integration needs from a first state, saved with the unit: the
 * temperature format, the modes, the setpoint limits and the probes.
 * @param {object} state a parseCdState() result
 * @param {object} format a cdFormat() result
 */
export function summarizeWaterHeater(state, format) {
  const temps = celsius(state, format);
  const valid = temps.min > 0 && temps.max > temps.min;
  return {
    known: true,
    encoding: format.encoding,
    forced: format.forced,
    extended: state.extended,
    modes: selectableModes(state).map(([name]) => MODE_VALUES[name]),
    min: valid ? Math.ceil(temps.min) : DEFAULT_LIMITS.min,
    max: valid ? Math.floor(temps.max) : DEFAULT_LIMITS.max,
    // A probe the tank does not have reads 0.
    top: state.raw.top > 0,
    bottom: state.raw.bottom > 0,
    electricHeater: state.electricHeaterSupport,
  };
}

/**
 * A state with its temperatures in °C, as the record keeps it. The format is
 * checked on every state (a unit first read while displaying °F, a forced
 * unit first read below 35 °C): `changed` says the caps learnt something.
 * @returns {{ state: object, changed: boolean }}
 */
export function waterHeaterReading(record, state) {
  const format = mergeFormat(record.caps, cdFormat(record.model, state));
  const changed = format.encoding !== record.caps.encoding || format.forced !== record.caps.forced;
  if (changed) {
    Object.assign(record.caps, format);
  }
  // Without a known encoding, only a °F state can be read.
  const readable = state.fahrenheit || format.encoding !== null;
  return { state: { ...state, temps: readable ? celsius(state, format) : null }, changed };
}

/**
 * The features of a water heater: `{ key, category, type, ... }` without ids.
 * @param {object} record the hub record (caps)
 * @param {string} language
 */
export function waterHeaterFeatureSpecs(record, language) {
  const names = WH_NAMES[language];
  const { caps } = record;
  const control = (key, category, type, extra) => ({
    key,
    name: names[key],
    category,
    type,
    read_only: false,
    has_feedback: true,
    min: 0,
    max: 1,
    ...extra,
  });
  const sensor = (key, category, type, extra) => ({
    key,
    name: names[key],
    category,
    type,
    read_only: true,
    has_feedback: false,
    ...extra,
  });
  const temperature = (key, min = 0, max = 100) =>
    sensor(key, 'temperature-sensor', 'decimal', { unit: 'celsius', min, max });
  const flag = (key) => sensor(key, 'input', 'binary', { min: 0, max: 1 });
  const specs = [
    control(WH_KEYS.POWER, 'water-heater', 'binary'),
    control(WH_KEYS.MODE, 'text', 'select', {
      min: 0,
      max: 0,
      supported_options: caps.modes.map((value, index) => ({
        value,
        label: names[value],
        sort_order: index,
      })),
    }),
    control(WH_KEYS.TARGET_TEMPERATURE, 'water-heater', 'target-temperature', {
      unit: 'celsius',
      min: caps.min,
      max: caps.max,
      step: 1,
    }),
    temperature(WH_KEYS.WATER_TEMPERATURE),
  ];
  if (caps.top) specs.push(temperature(WH_KEYS.TANK_TOP));
  if (caps.bottom) specs.push(temperature(WH_KEYS.TANK_BOTTOM));
  specs.push(
    temperature(WH_KEYS.OUTDOOR_TEMPERATURE, -40, 60),
    sensor(WH_KEYS.HEATING, 'water-heater', 'heating', { min: 0, max: 1 }),
    flag(WH_KEYS.COMPRESSOR),
  );
  if (caps.electricHeater) specs.push(flag(WH_KEYS.ELECTRIC_HEATER));
  specs.push(sensor(WH_KEYS.ERROR, 'text', 'text', { min: 0, max: 0 }));
  return specs;
}

export const waterHeaterIds = (gladys, deviceId) =>
  gladys.externalIds(WATER_HEATER_TYPE, String(deviceId));

/** The last 4 hex digits of the SSID ("net_cd_1A2B") tell twin units apart. */
export function waterHeaterName(record, language) {
  const suffix = /_([0-9A-Fa-f]{4})$/.exec(record.ssid ?? '')?.[1];
  const name = WH_NAMES[language].device;
  return suffix ? `${name} ${suffix.toUpperCase()}` : name;
}

/** The discovery payload of a water heater. */
export function buildWaterHeater(gladys, record, language) {
  const ids = waterHeaterIds(gladys, record.id);
  return {
    name: waterHeaterName(record, language),
    external_id: ids.device,
    model: record.model ? `Midea ${record.model}` : 'Midea',
    // Same polling as the air conditioners (src/devices.js).
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    params: [
      { name: 'IP_ADDRESS', value: record.host },
      { name: 'PROTOCOL', value: `V${record.version}` },
    ],
    features: waterHeaterFeatureSpecs(record, language).map(({ key, ...feature }) => ({
      ...feature,
      external_id: ids.feature(key),
    })),
  };
}

/** The Gladys value of a mode code, or undefined (none, vacation, unknown). */
function modeValue(record, state) {
  if (state.vacation) {
    return undefined;
  }
  const name = cdModeTable(record.caps.extended)[state.mode];
  return name ? MODE_VALUES[name] : undefined;
}

/** The value of every feature from the last reading, by feature key. */
export function waterHeaterValues(record, language = 'en') {
  const state = record.state;
  if (!state?.temps) {
    return {};
  }
  const bool = (value) => (value ? 1 : 0);
  const { temps } = state;
  const electric = state.topHeater || state.bottomHeater;
  return {
    [WH_KEYS.POWER]: bool(state.power),
    [WH_KEYS.MODE]: modeValue(record, state),
    [WH_KEYS.TARGET_TEMPERATURE]: temps.target,
    [WH_KEYS.WATER_TEMPERATURE]: temps.current,
    [WH_KEYS.TANK_TOP]: temps.top,
    [WH_KEYS.TANK_BOTTOM]: temps.bottom,
    [WH_KEYS.OUTDOOR_TEMPERATURE]: temps.outdoor,
    [WH_KEYS.HEATING]: bool(state.power && (state.compressorOn || electric)),
    [WH_KEYS.COMPRESSOR]: bool(state.compressorOn),
    [WH_KEYS.ELECTRIC_HEATER]: bool(electric),
    // The number the unit gives: no table of the codes is published.
    [WH_KEYS.ERROR]: state.errorCode
      ? `#${state.errorCode}`
      : (WH_NAMES[language] ?? WH_NAMES.en)['no-error'],
  };
}

/**
 * The unit settings after a Gladys command, from the current state.
 * @param {object} record
 * @param {string} key feature key
 * @param {number|string} value Gladys value (a string for the mode)
 * @returns {{ power: boolean, mode: number, target: number }} setCdCommand input
 * @throws on an unknown feature, a value the unit cannot take, or a state the
 *   integration must not override (vacation, Fahrenheit display)
 */
export function waterHeaterCommand(record, key, value) {
  const { state, caps } = record;
  if (state.vacation) {
    throw new Error('The water heater is in vacation mode: end it in the Midea app first');
  }
  if (state.fahrenheit) {
    throw new Error('The water heater displays °F: switch it to °C to control it from Gladys');
  }
  if (!caps.encoding || !state.temps) {
    throw new Error('The temperature format of this water heater is not known yet');
  }
  const table = cdModeTable(caps.extended);
  const current = table[state.mode] ? state.mode : 0;
  const next = { power: state.power, mode: current, target: state.temps.target };
  switch (key) {
    case WH_KEYS.POWER: {
      const number = Number(value);
      if (number !== 0 && number !== 1) {
        throw new Error(`Invalid value ${value} for ${key}`);
      }
      next.power = number === 1;
      break;
    }
    case WH_KEYS.MODE: {
      const name = Object.keys(MODE_VALUES).find((item) => MODE_VALUES[item] === String(value));
      const code = Object.keys(table).find((item) => table[item] === name);
      if (!caps.modes.includes(String(value)) || code === undefined) {
        throw new Error(`This water heater has no mode ${value}`);
      }
      next.mode = Number(code);
      // midea-local: picking a mode switches the unit on.
      next.power = true;
      break;
    }
    case WH_KEYS.TARGET_TEMPERATURE: {
      const number = Number(value);
      if (!Number.isFinite(number)) {
        throw new Error(`Invalid value ${value} for ${key}`);
      }
      next.target = Math.min(caps.max, Math.max(caps.min, Math.round(number)));
      break;
    }
    default:
      throw new Error(`The feature ${key} cannot be controlled`);
  }
  // A unit that reported no setpoint yet gets the lowest one, never 0.
  if (!(next.target >= caps.min)) {
    next.target = Math.max(caps.min, Math.min(caps.max, next.target || caps.min));
  }
  return next;
}

/** The state assumed after a command the unit did not answer with a state. */
export function assumeWaterHeater(state, settings) {
  return {
    ...state,
    power: settings.power,
    mode: settings.mode,
    temps: { ...state.temps, target: settings.target },
  };
}
