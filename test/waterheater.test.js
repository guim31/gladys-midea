// -----------------------------------------------------------------------------
// Heat pump water heaters (appliance 0xCD): the frames against midea-local
// itself (test/fixtures/midea-local-cd-vectors.json, produced by running
// midea-local on fixed inputs and on the real RSJRAC status frames of its own
// tests), the temperature formats, then the hub against fake water heaters:
// discovery, features, states, commands, notifications, triggers, report.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  cdFormat,
  cdModeTable,
  celsius,
  decodeCdResponse,
  getCdQueryCommand,
  mergeFormat,
  selectableModes,
  setCdCommand,
} from '../src/midea/cd.js';
import { WH_KEYS, waterHeaterIds } from '../src/waterheater.js';
import { TRIGGERS } from '../src/hub.js';
import { FakeMidea, FakeWaterHeater, createAll, createWorld } from './helpers/world.js';

const vectors = JSON.parse(
  await readFile(new URL('./fixtures/midea-local-cd-vectors.json', import.meta.url), 'utf8'),
);

// --- Frames ----------------------------------------------------------------------

test('CD query and set frames are byte for byte those of midea-local', () => {
  for (const { protocol, frame } of vectors.queries) {
    assert.equal(getCdQueryCommand({ protocol }).toString('hex'), frame);
  }
  for (const { protocol, input, frame } of vectors.sets) {
    const built = setCdCommand(
      {
        power: input.power,
        mode: input.mode,
        target: input.target,
        encoding: input.old ? 'old' : 'new',
        trValue: input.tr ?? undefined,
        maxTemperature: input.max_ts,
      },
      { protocol },
    );
    assert.equal(built.toString('hex'), frame, JSON.stringify(input));
  }
});

test('CD states decode as midea-local decodes them (real RSJRAC frames included)', () => {
  for (const { name, frame, body } of vectors.states) {
    const { kind, state } = decodeCdResponse(Buffer.from(frame, 'hex'));
    assert.equal(kind, 'state', name);
    assert.deepEqual(
      {
        power: state.power,
        mode: state.mode,
        target_temperature: state.raw.target,
        current_temperature: state.raw.current,
        top_temperature: state.raw.top,
        bottom_temperature: state.raw.bottom,
        outdoor_temperature: state.raw.outdoor,
        max_temperature: state.raw.max,
        min_temperature: state.raw.min,
        error_code: state.errorCode,
        compressor_status: state.compressorOn,
        top_elec_heat: state.topHeater,
        bottom_elec_heat: state.bottomHeater,
        elec_heat: state.electricHeaterSupport,
        vacation_mode: state.vacation,
        fahrenheit: state.fahrenheit,
        support_boost_mode: state.supportBoostMode,
        support_silent_mode: state.supportSilentMode,
        support_electric_mode: state.supportElectricMode,
        support_heat_pump_mode: state.supportHeatPumpMode,
        support_smart_mode: state.supportSmartMode,
      },
      body,
      name,
    );
  }
});

test('modes and offered modes are those of midea-local', () => {
  for (const { name, frame, devices } of vectors.states) {
    const { state } = decodeCdResponse(Buffer.from(frame, 'hex'));
    const expected = devices.RSJRAC01;
    assert.equal(cdModeTable(state.extended)[state.mode], expected.mode, name);
    assert.deepEqual(
      selectableModes(state).map(([mode]) => mode),
      expected.preset_modes.filter((mode) => mode !== 'none'),
      name,
    );
  }
});

test('temperatures: the models midea-local lists convert as midea-local converts them', () => {
  for (const { name, frame, devices } of vectors.states) {
    const { state } = decodeCdResponse(Buffer.from(frame, 'hex'));
    for (const model of ['RSJRAC01', 'RSJRAC06']) {
      const ours = celsius(state, cdFormat(model, state));
      const theirs = devices[model];
      for (const key of ['target', 'max', 'min']) {
        assert.equal(ours[key], theirs[`${key}_temperature`], `${name} ${model} ${key}`);
      }
      // midea-local rounds the older encoding to the degree; it is kept to the half here.
      assert.ok(
        Math.abs(ours.current - theirs.current_temperature) <= 0.5,
        `${name} ${model} current`,
      );
      if (theirs.outdoor_temperature <= 127) {
        assert.ok(
          Math.abs(ours.outdoor - theirs.outdoor_temperature) <= 0.1,
          `${name} ${model} outdoor`,
        );
      }
    }
  }
});

test('temperatures: an unknown model gets its format from its own frame', () => {
  const states = Object.fromEntries(
    vectors.states.map(({ name, frame }) => [
      name,
      decodeCdResponse(Buffer.from(frame, 'hex')).state,
    ]),
  );
  // Older encoding: a limit of 100 or more.
  const old = states['old-short'];
  assert.deepEqual(cdFormat('RSJ18RD2', old), { encoding: 'old', forced: false });
  assert.deepEqual(celsius(old, cdFormat('RSJ18RD2', old)), {
    target: 59,
    current: 57.5,
    top: 56.5,
    bottom: 56,
    outdoor: 20,
    max: 65,
    min: 35,
  });
  // The real RSJRAC capture: setpoint in °C, tank in the older encoding
  // (138 → 54 °C, next to the 52 and 53 °C probes), outdoor in °F (68 → 20 °C).
  const capture = states['rsjrac-app-fix-64'];
  const format = cdFormat('RSJRAC02', capture);
  assert.deepEqual(format, { encoding: 'new', forced: true });
  const temps = celsius(capture, format);
  assert.deepEqual([temps.target, temps.current, temps.outdoor], [56, 54, 20]);
  // Plain °C everywhere, a frosty air intake (251 → -5 °C).
  const plain = states['extended-boost'];
  assert.deepEqual(cdFormat('RSJRAC02', plain), { encoding: 'new', forced: false });
  assert.deepEqual(celsius(plain, cdFormat('RSJRAC02', plain)).outdoor, -5);
  // A cold bottom probe does not make a plain °C tank look forced.
  const cold = { ...plain, raw: { ...plain.raw, current: 55, top: 55, bottom: 12 } };
  assert.deepEqual(cdFormat('RSJRAC02', cold), { encoding: 'new', forced: false });
  // °F bytes tell nothing of the °C encoding (149 °F is no older-encoded limit).
  const fahrenheit = { ...plain, fahrenheit: true, raw: { ...plain.raw, max: 149, target: 122 } };
  assert.deepEqual(cdFormat('RSJRAC02', fahrenheit), { encoding: null, forced: false });
  assert.deepEqual(celsius(fahrenheit, { encoding: null, forced: false }).target, 50);
  // What a state cannot tell is kept from the earlier ones.
  assert.deepEqual(
    mergeFormat({ encoding: 'new', forced: true }, { encoding: null, forced: false }),
    {
      encoding: 'new',
      forced: true,
    },
  );
  assert.deepEqual(
    mergeFormat({ encoding: 'new', forced: true }, { encoding: 'new', forced: false }),
    {
      encoding: 'new',
      forced: true,
    },
  );
  assert.deepEqual(mergeFormat(null, null), { encoding: null, forced: false });
  // Limits still at 0: the format waits for a later frame.
  const empty = { ...plain, raw: { ...plain.raw, max: 0, min: 0, target: 0 } };
  assert.equal(cdFormat('RSJRAC02', empty), null);
});

// --- Hub -------------------------------------------------------------------------

const ids = (world, unit) => waterHeaterIds(world.gladys, unit.id);
const deviceOf = (world, unit) =>
  world.fake.discoveredDevices.find((device) => device.external_id === ids(world, unit).device);
const featureOf = (world, unit, key) =>
  deviceOf(world, unit).features.find((item) => item.external_id === ids(world, unit).feature(key));
const keysOf = (device) =>
  device.features.map((feature) => feature.external_id.slice(device.external_id.length + 1));
const lastState = (world, unit, key) => world.fake.lastState(ids(world, unit).feature(key));
const setValue = (world, unit, key, value) =>
  world.fake.setValue(deviceOf(world, unit), featureOf(world, unit, key), value);

async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.app.stop());
  await createAll(world);
  return world;
}

test('discovery: an RSJRAC02 tank becomes a water heater (issue #23)', async (t) => {
  const ac = new FakeMidea({ host: '192.0.2.10' });
  const unit = new FakeWaterHeater({ host: '192.0.2.60', version: 3 });
  const world = await createWorld({ units: [ac, unit], config: { language: 'fr' } });
  t.after(() => world.app.stop());
  assert.deepEqual(world.hub.summary().unsupported, []);
  const device = deviceOf(world, unit);
  assert.match(device.name, /^Chauffe-eau thermodynamique [0-9A-F]{4}$/);
  assert.equal(device.external_id, `ext:test-integration:water-heater:${unit.id}`);
  assert.equal(device.model, 'Midea RSJRAC02');
  assert.deepEqual(keysOf(device), [
    WH_KEYS.POWER,
    WH_KEYS.MODE,
    WH_KEYS.TARGET_TEMPERATURE,
    WH_KEYS.WATER_TEMPERATURE,
    WH_KEYS.TANK_TOP,
    WH_KEYS.TANK_BOTTOM,
    WH_KEYS.OUTDOOR_TEMPERATURE,
    WH_KEYS.HEATING,
    WH_KEYS.COMPRESSOR,
    WH_KEYS.ELECTRIC_HEATER,
    WH_KEYS.ERROR,
  ]);
  const target = featureOf(world, unit, WH_KEYS.TARGET_TEMPERATURE);
  assert.deepEqual(
    [target.category, target.type, target.min, target.max, target.unit],
    ['water-heater', 'target-temperature', 38, 70, 'celsius'],
  );
  const mode = featureOf(world, unit, WH_KEYS.MODE);
  assert.deepEqual([mode.category, mode.type], ['text', 'select']);
  assert.deepEqual(
    mode.supported_options.map((option) => [option.value, option.label]),
    [
      ['energy-save', "Économie d'énergie"],
      ['hybrid', 'Hybride'],
      ['electric-heater', 'Résistance électrique'],
      ['smart', 'Intelligent'],
      ['heat-pump', 'Pompe à chaleur seule'],
      ['boost', 'Boost'],
      ['silent', 'Silencieux'],
    ],
  );
});

test('discovery: an older tank gets the older modes, no probe it lacks', async (t) => {
  const unit = new FakeWaterHeater({
    host: '192.0.2.60',
    format: 'old',
    model: 'RSJ18RD2',
    state: { extended: false, top: 0, bottom: 0, electricHeaterSupport: false, max: 65, min: 35 },
  });
  const world = await createWorld({ units: [unit] });
  t.after(() => world.app.stop());
  const device = deviceOf(world, unit);
  assert.deepEqual(
    featureOf(world, unit, WH_KEYS.MODE).supported_options.map((option) => option.value),
    ['energy-save', 'standard', 'dual', 'smart'],
  );
  assert.equal(keysOf(device).includes(WH_KEYS.TANK_TOP), false);
  assert.equal(keysOf(device).includes(WH_KEYS.ELECTRIC_HEATER), false);
  const target = featureOf(world, unit, WH_KEYS.TARGET_TEMPERATURE);
  assert.deepEqual([target.min, target.max], [35, 65]);
});

for (const format of ['new', 'old', 'forced']) {
  test(`states: every value in °C, ${format} temperature format`, async (t) => {
    const unit = new FakeWaterHeater({ host: '192.0.2.60', format });
    const world = await createdWorld(t, { units: [unit] });
    await world.hub.pollAll({ force: true });
    assert.equal(lastState(world, unit, WH_KEYS.POWER), 1);
    assert.equal(lastState(world, unit, WH_KEYS.MODE), 'energy-save');
    assert.equal(lastState(world, unit, WH_KEYS.TARGET_TEMPERATURE), 55);
    assert.equal(lastState(world, unit, WH_KEYS.WATER_TEMPERATURE), 52);
    assert.equal(lastState(world, unit, WH_KEYS.TANK_TOP), 54);
    assert.equal(lastState(world, unit, WH_KEYS.TANK_BOTTOM), 47);
    assert.equal(
      lastState(world, unit, WH_KEYS.OUTDOOR_TEMPERATURE),
      format === 'forced' ? 12.2 : 12,
    );
    assert.equal(lastState(world, unit, WH_KEYS.HEATING), 1);
    assert.equal(lastState(world, unit, WH_KEYS.COMPRESSOR), 1);
    assert.equal(lastState(world, unit, WH_KEYS.ELECTRIC_HEATER), 0);
    assert.equal(lastState(world, unit, WH_KEYS.ERROR), 'No error');
  });
}

test('states: an extended mode, the electric heater, then the unit off', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60' });
  const world = await createdWorld(t, { units: [unit] });
  Object.assign(unit.state, { mode: 9, compressor: false, topHeater: true });
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.MODE), 'boost');
  assert.equal(lastState(world, unit, WH_KEYS.ELECTRIC_HEATER), 1);
  assert.equal(lastState(world, unit, WH_KEYS.HEATING), 1);
  unit.state.power = false;
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.POWER), 0);
  assert.equal(lastState(world, unit, WH_KEYS.HEATING), 0);
});

test('commands: one control frame with power, mode and setpoint; the echoed hysteresis kept', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60', version: 3 });
  const world = await createdWorld(t, { units: [unit] });
  assert.deepEqual(await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 60), {
    success: true,
  });
  let [sent] = unit.sets.slice(-1);
  // body type, 0x01, power, mode, setpoint, hysteresis (midea-local's default 5)
  assert.deepEqual([...sent.subarray(0, 6)], [0x01, 0x01, 1, 1, 60, 5]);
  assert.equal(sent.length, 25);
  assert.equal(sent[23], 70, 'tsMax, the unit limit');
  assert.equal(lastState(world, unit, WH_KEYS.TARGET_TEMPERATURE), 60);

  await setValue(world, unit, WH_KEYS.MODE, 'boost');
  [sent] = unit.sets.slice(-1);
  assert.deepEqual([...sent.subarray(0, 6)], [0x01, 0x01, 1, 9, 60, 3], 'echoed hysteresis');
  assert.equal(unit.state.mode, 9);

  await setValue(world, unit, WH_KEYS.POWER, 0);
  assert.equal(unit.state.power, false);
  assert.equal(unit.state.mode, 9, 'mode kept');
  assert.equal(lastState(world, unit, WH_KEYS.POWER), 0);

  // Picking a mode switches the tank on again (midea-local).
  await setValue(world, unit, WH_KEYS.MODE, 'heat-pump');
  assert.deepEqual([unit.state.power, unit.state.mode], [true, 5]);
});

test('commands: the setpoint stays within the unit limits, in its own encoding', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60', format: 'old', model: 'RSJ18RD2' });
  const world = await createdWorld(t, { units: [unit] });
  await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 85);
  assert.equal(unit.sets.at(-1)[4], 70 * 2 + 30);
  assert.equal(unit.state.target, 70);
  await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 10);
  assert.equal(unit.state.target, 38);
});

test('commands: refused without sending anything when they cannot be right', async (t) => {
  const unit = new FakeWaterHeater({
    host: '192.0.2.60',
    state: { extended: false, mode: 2 },
  });
  const world = await createdWorld(t, { units: [unit] });
  const sent = () => unit.sets.length;
  const before = sent();
  // A mode of the extended units on an older one.
  assert.equal((await setValue(world, unit, WH_KEYS.MODE, 'boost')).success, false);
  assert.equal((await setValue(world, unit, WH_KEYS.POWER, 2)).success, false);
  assert.equal((await setValue(world, unit, WH_KEYS.HEATING, 1)).success, false);
  // Vacation mode and a °F display are left to the Midea app.
  unit.state.vacation = true;
  await world.hub.pollAll({ force: true });
  assert.equal((await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 50)).success, false);
  unit.state.vacation = false;
  unit.state.fahrenheit = true;
  await world.hub.pollAll({ force: true });
  assert.equal((await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 50)).success, false);
  assert.equal(sent(), before);
});

test('format: a tank first read in °F is shown, then controlled once back in °C (review)', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60', state: { fahrenheit: true, target: 50 } });
  const world = await createdWorld(t, { units: [unit] });
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.TARGET_TEMPERATURE), 50);
  const target = featureOf(world, unit, WH_KEYS.TARGET_TEMPERATURE);
  assert.deepEqual([target.min, target.max], [38, 70]);
  const before = unit.sets.length;
  assert.equal((await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 55)).success, false);
  assert.equal(unit.sets.length, before);
  // Back in °C: plain bytes, never 2 × 50 + 30.
  unit.state.fahrenheit = false;
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.TARGET_TEMPERATURE), 50);
  await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 52);
  assert.equal(unit.state.rawTarget, 52);
});

test('format: a forced tank first read below 35 °C is recognised later, for good', async (t) => {
  const unit = new FakeWaterHeater({
    host: '192.0.2.60',
    format: 'forced',
    state: { current: 30 },
  });
  const world = await createdWorld(t, { units: [unit] });
  unit.state.current = 52;
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.WATER_TEMPERATURE), 52);
  assert.equal(lastState(world, unit, WH_KEYS.OUTDOOR_TEMPERATURE), 12.2);
  unit.state.current = 30;
  await world.hub.pollAll({ force: true });
  assert.equal(lastState(world, unit, WH_KEYS.WATER_TEMPERATURE), 30);
  assert.deepEqual(
    [world.hub.records.get(unit.id).caps.encoding, world.hub.records.get(unit.id).caps.forced],
    ['new', true],
  );
});

test('commands: tsMax is the unit current limit', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60' });
  const world = await createdWorld(t, { units: [unit] });
  unit.state.max = 65;
  await world.hub.pollAll({ force: true });
  await setValue(world, unit, WH_KEYS.TARGET_TEMPERATURE, 50);
  assert.equal(unit.sets.at(-1)[23], 65);
});

test('notifications: a change made on the unit is taken at once', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60' });
  const world = await createdWorld(t, { units: [unit] });
  await world.hub.pollAll({ force: true });
  unit.state.target = 48;
  unit.push();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await world.hub.idle();
  assert.equal(lastState(world, unit, WH_KEYS.TARGET_TEMPERATURE), 48);
});

test('triggers: a new error code of the water heater fires the unit error', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60' });
  const world = await createdWorld(t, { units: [unit], config: { language: 'en' } });
  await world.hub.pollAll({ force: true });
  unit.state.errorCode = 12;
  await world.hub.pollAll({ force: true });
  await world.hub.pollAll({ force: true });
  await world.hub.idle();
  assert.deepEqual(
    world.fake.sceneEvents.map(({ key, data }) => [key, data]),
    [[TRIGGERS.ERROR, { device: ids(world, unit).device, error_code: 12, error_display: '#12' }]],
  );
  assert.equal(lastState(world, unit, WH_KEYS.ERROR), '#12');
});

test('unit test report: the water heater is read with queries only', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60', version: 3 });
  const world = await createdWorld(t, { units: [unit] });
  const before = unit.sets.length;
  const ack = await world.fake.action('test_device', { device: ids(world, unit).device });
  const text = ack.data.message.en ?? ack.data.message;
  assert.match(text, /water heater 0xCD/);
  assert.match(text, /appliance \(0xA0\): sent aa1dcd/);
  assert.match(text, /body hidden/);
  assert.match(text, /general state \(0x01\): sent aa0ccd/);
  assert.match(text, /decoded: \{"kind":"state"/);
  assert.equal(unit.sets.length, before);
});

test('a restart keeps the water heater and its features', async (t) => {
  const unit = new FakeWaterHeater({ host: '192.0.2.60' });
  const world = await createdWorld(t, { units: [unit] });
  const before = deviceOf(world, unit);
  await world.app.stop();
  unit.online = false;
  const again = await createWorld({
    units: [unit],
    dataDir: world.dataDir,
    created: world.fake.discoveredDevices,
  });
  t.after(() => again.app.stop());
  assert.deepEqual(deviceOf(again, unit), before);
});
