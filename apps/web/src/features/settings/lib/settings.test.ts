import type { ConfigSettingDto } from '@edhas/contracts';
import { describe, expect, it } from 'vitest';
import {
  canSave,
  confirmCopy,
  displayValue,
  draftError,
  groupSettings,
  invalidSettings,
  isChanged,
  isDefaultDraft,
  normalizeDraft,
  rangeHint,
  searchSettings,
  draftFromKinds,
  kindOptions,
  kindsFromDraft,
  resolveTab,
  sectionTone,
} from './settings';

const setting = (over: Partial<ConfigSettingDto> = {}): ConfigSettingDto => ({
  key: 'GEO_FENCE_RADIUS_METERS',
  module: 'FIELD_ACTIVITY',
  moduleLabel: 'Field activity and compliance',
  label: 'Geofence radius',
  description: 'Radius, in meters, a Dr/Chemist Call must be logged within.',
  type: 'INTEGER',
  min: 1,
  max: 100000,
  unit: 'meters',
  options: null,
  choices: null,
  default: '100',
  impact: 'NORMAL',
  impactNote: null,
  value: '100',
  isDefault: true,
  valid: true,
  invalidReason: null,
  updatedBy: null,
  updatedAt: '2026-10-01T00:00:00Z',
  ...over,
});
const month = setting({ key: 'FY_START_MONTH', module: 'SYSTEM', moduleLabel: 'System', label: 'Financial year starts in', type: 'MONTH', min: null, max: null, unit: null, options: ['JANUARY', 'APRIL', 'DECEMBER'], default: 'APRIL', value: 'APRIL', impact: 'HIGH', impactNote: 'Moves the boundary of the financial year.' });

describe('groupSettings / searchSettings', () => {
  const list = [setting(), setting({ key: 'SYNC_MAX_BATCH', module: 'SYNC', moduleLabel: 'Phone sync', label: 'Most records per push', description: 'Most records the app may send in one push.' }), setting({ key: 'GEO_MAX_ACCURACY_METERS', label: 'Least accurate GPS reading trusted', description: 'A reading less accurate than this cannot confirm a call.' })];
  it('groups by module, keeping the server’s order within and between groups', () => {
    const groups = groupSettings(list);
    expect(groups.map((g) => [g.module, g.items.map((i) => i.key)])).toEqual([
      ['FIELD_ACTIVITY', ['GEO_FENCE_RADIUS_METERS', 'GEO_MAX_ACCURACY_METERS']],
      ['SYNC', ['SYNC_MAX_BATCH']],
    ]);
    expect(groups[1]?.label).toBe('Phone sync');
  });
  it('searches the name, description, key and group without regard to case', () => {
    const keys = (term: string) => searchSettings(list, term).map((h) => h.setting.key);
    expect(keys('radius')).toEqual(['GEO_FENCE_RADIUS_METERS']);
    expect(keys('PHONE SYNC')).toEqual(['SYNC_MAX_BATCH']);
    expect(keys('sync_max')).toHaveLength(1);
    expect(keys('nothing like this')).toEqual([]);
  });
  it('finds nothing for an empty term: the screen shows the whole list instead', () => {
    expect(searchSettings(list, '  ')).toEqual([]);
  });
  it('finds a setting by the value it holds now and by its default, and says which matched', () => {
    const changed = [setting({ value: '250', isDefault: false }), setting({ key: 'SYNC_MAX_BATCH', module: 'SYNC', moduleLabel: 'Phone sync', label: 'Most records per push', description: 'Most records the app may send in one push.', default: '100', value: '100' })];
    expect(searchSettings(changed, '250 meters').map((h) => [h.setting.key, h.matchedIn])).toEqual([['GEO_FENCE_RADIUS_METERS', 'current value']]);
    // The default of the changed one is 100 as well, but a name or value hit ranks first: only the second has 100 as its value.
    expect(searchSettings(changed, '100')[0]?.setting.key).toBe('SYNC_MAX_BATCH');
    expect(searchSettings(changed, 'changed from default').map((h) => h.setting.key)).toEqual(['GEO_FENCE_RADIUS_METERS']);
    expect(searchSettings([month], 'high impact')[0]?.matchedIn).toBe('status');
  });
  it('wants every word to match somewhere, and puts a name match before a description match', () => {
    expect(searchSettings(list, 'radius meters').map((h) => h.setting.key)).toEqual(['GEO_FENCE_RADIUS_METERS']);
    expect(searchSettings(list, 'radius banana')).toEqual([]);
    const ordered = searchSettings(list, 'reading').map((h) => h.setting.key);
    expect(ordered).toEqual(['GEO_MAX_ACCURACY_METERS']);
    const both = [setting({ key: 'A', label: 'Zeta', description: 'about deadline' }), setting({ key: 'B', label: 'Deadline', description: 'x' })];
    expect(searchSettings(both, 'deadline').map((h) => h.setting.key)).toEqual(['B', 'A']);
  });
  it('counts the stored values that break their own rules', () => {
    expect(invalidSettings([setting(), setting({ valid: false })])).toBe(1);
  });
});

describe('displayValue / rangeHint', () => {
  it('shows a value as a person reads it', () => {
    expect(displayValue(setting(), '100')).toBe('100 meters');
    expect(displayValue(setting({ unit: null }), '65536')).toBe('65,536');
    expect(displayValue(setting({ type: 'BOOLEAN' }), 'true')).toBe('On');
    expect(displayValue(setting({ type: 'BOOLEAN' }), 'false')).toBe('Off');
    expect(displayValue(month, 'JANUARY')).toBe('January');
    expect(displayValue(setting({ type: 'KIND_LIST' }), 'NONE')).toBe('None');
    expect(displayValue(setting({ type: 'KIND_LIST' }), 'DAILY_PLAN,LEAVE')).toBe('Daily plan, Leave');
    expect(displayValue(setting({ type: 'TIME' }), '10:00')).toBe('10:00');
  });
  it('says what a value may be', () => {
    expect(rangeHint(setting())).toBe('1 to 1,00,000 meters');
    expect(rangeHint(setting({ type: 'TIME' }))).toMatch(/HH:MM/);
    expect(rangeHint(setting({ type: 'BOOLEAN' }))).toBe('On or off');
  });
});

describe('draftError mirrors the server', () => {
  it('holds a whole number to its limits, ends included', () => {
    expect(draftError(setting(), '1')).toBeUndefined();
    expect(draftError(setting(), ' 100000 ')).toBeUndefined();
    for (const bad of ['0', '100001', '-5', '1.5', 'ten', '', '1e3']) expect(draftError(setting(), bad), bad).toBe('Use a whole number from 1 to 1,00,000.');
  });
  it('reads a time exactly as the system does', () => {
    const t = setting({ type: 'TIME' });
    expect(draftError(t, '09:05')).toBeUndefined();
    for (const bad of ['9:05', '24:00', '10:60', '10am', '']) expect(draftError(t, bad), bad).toBeDefined();
  });
  it('needs a month or weekday from the list, in any case', () => {
    expect(draftError(month, 'january')).toBeUndefined();
    expect(draftError(month, 'FEBRUARY')).toBeDefined();
    expect(draftError(month, '4')).toBeDefined();
  });
  it('needs on or off for a switch', () => {
    expect(draftError(setting({ type: 'BOOLEAN' }), 'true')).toBeUndefined();
    expect(draftError(setting({ type: 'BOOLEAN' }), 'yes')).toBeDefined();
  });
  it('accepts a real timezone and refuses a made-up one', () => {
    const tz = setting({ type: 'TIMEZONE' });
    expect(draftError(tz, 'Asia/Kolkata')).toBeUndefined();
    expect(draftError(tz, 'UTC')).toBeUndefined();
    for (const bad of ['Mars/Olympus', '', 'banana']) expect(draftError(tz, bad), bad).toBeDefined();
  });
  it('accepts NONE or a list of kinds, and refuses a mix or a malformed name', () => {
    const k = setting({ type: 'KIND_LIST' });
    expect(draftError(k, 'none')).toBeUndefined();
    expect(draftError(k, 'daily_plan, leave')).toBeUndefined();
    for (const bad of ['', ',', 'daily plan', 'NONE,LEAVE', '9LEAVE']) expect(draftError(k, bad), bad).toBeDefined();
    expect(draftError(k, Array.from({ length: 21 }, (_, i) => `K${i}`).join(','))).toBe('At most 20 kinds.');
  });
});

describe('normalizeDraft / isChanged / canSave', () => {
  it('writes a value the way the server stores it', () => {
    expect(normalizeDraft('MONTH', ' january ')).toBe('JANUARY');
    expect(normalizeDraft('INTEGER', ' 0150 ')).toBe('150');
    expect(normalizeDraft('BOOLEAN', 'TRUE')).toBe('true');
    expect(normalizeDraft('KIND_LIST', 'daily_plan, leave ,daily_plan')).toBe('DAILY_PLAN,LEAVE');
    expect(normalizeDraft('KIND_LIST', ' none ')).toBe('NONE');
    expect(normalizeDraft('TIME', ' 09:05 ')).toBe('09:05');
  });
  it('has nothing to save for a draft equal to what is stored once normalised', () => {
    expect(isChanged(setting(), '100')).toBe(false);
    expect(isChanged(setting(), ' 0100 ')).toBe(false);
    expect(isChanged(setting(), '150')).toBe(true);
    expect(isChanged(month, 'april')).toBe(false);
  });
  it('can save only a valid change', () => {
    expect(canSave(setting(), '150')).toBe(true);
    expect(canSave(setting(), '100')).toBe(false);
    expect(canSave(setting(), 'banana')).toBe(false);
  });
  it('recognises a draft that is the default', () => {
    expect(isDefaultDraft(setting(), ' 100 ')).toBe(true);
    expect(isDefaultDraft(setting(), '150')).toBe(false);
  });
});

describe('confirmCopy', () => {
  it('is nothing for an ordinary setting, which just saves', () => {
    expect(confirmCopy(setting(), '150')).toBeNull();
  });
  it('names the change and what it moves for a high-impact setting', () => {
    expect(confirmCopy(month, 'january')).toEqual({
      title: 'Change financial year starts in?',
      note: 'Moves the boundary of the financial year.',
      change: 'April → January',
      confirm: 'Change it',
    });
  });
});

describe('sectionTone', () => {
  it('gives each known module its own light colour, Payroll red, header and rows alike', () => {
    expect(sectionTone('PAYROLL').header).toContain('bg-red-100');
    expect(sectionTone('PAYROLL').body).toContain('red-100');
    const modules = ['PAYROLL', 'APPROVAL', 'PLANNING', 'FIELD_ACTIVITY', 'NOTIFICATIONS', 'SYSTEM', 'HR', 'TERRITORY', 'FIELD_MASTER_DATA', 'AUTH', 'SALES', 'SYNC', 'PURCHASES'];
    const headers = modules.map((m) => sectionTone(m).header);
    expect(new Set(headers).size).toBe(modules.length);
  });
  it('gives a module added later the same colour every time', () => {
    expect(sectionTone('NEW_MODULE')).toBe(sectionTone('NEW_MODULE'));
  });
  it('keeps the header light, never the old deep colours with white text', () => {
    for (const m of ['PAYROLL', 'PLANNING', 'NEW_MODULE']) expect(sectionTone(m).header).not.toMatch(/-(600|700|800)\b|text-white/);
  });
});

describe('tabs', () => {
  const groups = [{ module: 'PLANNING' }, { module: 'APPROVAL' }];
  it('shows the tab asked for, and the Financial year tab when it is missing or unknown', () => {
    expect(resolveTab('APPROVAL', groups)).toBe('APPROVAL');
    expect(resolveTab('FINANCIAL_YEAR', groups)).toBe('FINANCIAL_YEAR');
    expect(resolveTab('', groups)).toBe('FINANCIAL_YEAR');
    expect(resolveTab('NOPE', groups)).toBe('FINANCIAL_YEAR');
  });
});

describe('kind lists', () => {
  const kinds = (key: string, value: string, label = key): ConfigSettingDto =>
    setting({ key, label, type: 'KIND_LIST', value, default: 'NONE', choices: [{ value: 'DOCTOR_SERVICE', label: 'Doctor service' }, { value: 'DCR', label: 'Daily report' }] });
  it('turns the stored text into chosen kinds and back, NONE meaning nothing chosen', () => {
    expect(kindsFromDraft('NONE')).toEqual([]);
    expect(kindsFromDraft(' none ')).toEqual([]);
    expect(kindsFromDraft('DCR, doctor_service')).toEqual(['DCR', 'DOCTOR_SERVICE']);
    expect(draftFromKinds([])).toBe('NONE');
    expect(draftFromKinds(['DCR', 'DOCTOR_SERVICE', 'DCR'])).toBe('DCR,DOCTOR_SERVICE');
  });
  it('offers each kind by its name, and shows a kind another list holds as taken', () => {
    const chain = kinds('APPROVAL_FULL_CHAIN_KINDS', 'NONE', 'Approvals that go up every layer');
    const auto = kinds('APPROVAL_AUTO_APPROVE_KINDS', 'DOCTOR_SERVICE', 'Approvals that need no approver');
    expect(kindOptions(chain, [chain, auto])).toEqual([
      { value: 'DOCTOR_SERVICE', label: 'Doctor service', disabledReason: 'already in “Approvals that need no approver”' },
      { value: 'DCR', label: 'Daily report', disabledReason: undefined },
    ]);
    expect(kindOptions(auto, [chain, auto]).every((o) => o.disabledReason === undefined)).toBe(true);
  });
  it('greys out an approval the server says cannot be chosen, with the server’s reason first', () => {
    const chain = setting({ key: 'APPROVAL_FULL_CHAIN_KINDS', label: 'Every layer', type: 'KIND_LIST', value: 'NONE', default: 'NONE', choices: [{ value: 'LEAVE', label: 'Leave', disabledReason: 'HR still gives the final approval.' }, { value: 'NEW_DOCTOR', label: 'New doctor' }] });
    const auto = setting({ key: 'APPROVAL_AUTO_APPROVE_KINDS', label: 'No approver', type: 'KIND_LIST', value: 'LEAVE', default: 'NONE', choices: null });
    expect(kindOptions(chain, [chain, auto])).toEqual([
      { value: 'LEAVE', label: 'Leave', disabledReason: 'HR still gives the final approval.' },
      { value: 'NEW_DOCTOR', label: 'New doctor', disabledReason: undefined },
    ]);
  });
});
