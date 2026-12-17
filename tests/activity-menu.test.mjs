import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_MENU,CUSTOM_ACTIVITY_SLOTS,GROUND_DUTY_SUBTYPES,canonicalDutyType,migrateActivityFields,
  inferGroundDutyType,LEGACY_TYPE_MAP,activityRule,isCustomActivityType
} from '../Common/modules/activity-menu.mjs';

test('final picker menu order is exact',()=>{
  assert.deepEqual([...ACTIVITY_MENU],[
    'Flight','Simulator','Standby','Positioning','Ground Duty',
    'Day Off','Sick Leave','Annual Leave','Other Leave',
    'Custom1','Custom2','Custom3','Custom4'
  ]);
  assert.equal(ACTIVITY_MENU.length,13);
  assert.deepEqual([...CUSTOM_ACTIVITY_SLOTS],['Custom1','Custom2','Custom3','Custom4']);
});

test('legacy duty types map without data loss',()=>{
  const cases=[
    ['STBY','Standby'],['HSBY','Standby'],['Standby','Standby'],
    ['DHP','Positioning'],['DHD','Positioning'],
    ['Ground Course','Ground Duty'],['GRT','Ground Duty'],
    ['Duty','Ground Duty'],['Flight Duty','Ground Duty'],['Office Duty','Ground Duty'],
    ['Day OFF','Day Off'],['OFF','Day Off'],
    ['Sick Leave','Sick Leave'],['Annual Leave','Annual Leave'],['Other Leave','Other Leave'],
    ['Flight','Flight'],['Simulator','Simulator']
  ];
  for(const [from,to] of cases)assert.equal(canonicalDutyType(from),to,`${from}→${to}`);
});

test('Ground Duty subtypes inferred from legacy rows',()=>{
  assert.equal(inferGroundDutyType({dutyType:'Ground Course'}),'Ground Training');
  assert.equal(inferGroundDutyType({dutyType:'Duty'}),'Office Duty');
  assert.equal(inferGroundDutyType({dutyType:'Flight Duty'}),'Other Duty');
  assert.equal(inferGroundDutyType({dutyType:'Ground Course',courseType:'SOD'}),'Office Duty');
  assert.equal(inferGroundDutyType({dutyType:'Ground Duty',groundDutyType:'Management'}),'Management');
});

test('migrateActivityFields keeps Positioning on DHP structure rule',()=>{
  assert.equal(migrateActivityFields({dutyType:'DHP'}).dutyType,'Positioning');
  assert.equal(activityRule('Positioning').credit,'editable');
  assert.equal(activityRule('Positioning').trip,'credit');
  assert.equal(activityRule('Standby').credit,'stored');
  assert.equal(activityRule('Ground Duty').credit,'editable-ground');
});

test('Ground Duty subtypes list is fixed',()=>{
  assert.deepEqual([...GROUND_DUTY_SUBTYPES],['Ground Training','Office Duty','Management','Other Duty']);
});

test('legacy map table covers removed menu items',()=>{
  assert.match(LEGACY_TYPE_MAP['Flight Duty'],/Ground Duty/);
  assert.match(LEGACY_TYPE_MAP.DHD,/Positioning/);
  assert.match(LEGACY_TYPE_MAP.STBY,/Standby/);
  assert.match(LEGACY_TYPE_MAP['Ground Course'],/Ground Training/);
});

test('DB-02 Custom activity slots keep non-Flight rules and stable ids',()=>{
  for(const id of CUSTOM_ACTIVITY_SLOTS){
    assert.equal(isCustomActivityType(id),true);
    assert.equal(canonicalDutyType(id),id);
    const rule=activityRule(id);
    assert.equal(rule.credit,'stored');
    assert.equal(rule.trip,'zero');
    assert.equal(rule.totals,'other');
    assert.notEqual(rule.credit,'flight-schedule');
    assert.deepEqual([...rule.fields],['dep','onDuty','offDuty','block']);
  }
});
