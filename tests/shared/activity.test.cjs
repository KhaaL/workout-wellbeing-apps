// WorkoutActivity: read-only views of other apps' saved data on this device. Tolerant of missing,
// broken or foreign data, Check-in days follow its day change time, and nothing is ever written.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
process.env.TZ='Europe/Stockholm';
const context=vm.createContext({});
vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../packages/app-ui/activity.js'),'utf8'),context);
const A=vm.runInContext('WorkoutActivity',context);
const plain=value=>JSON.parse(JSON.stringify(value));
const at=iso=>new Date(iso).getTime();
function store(data){
  const map=new Map(Object.entries(data).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)]));
  return {getItem:key=>map.has(key)?map.get(key):null,setItem:()=>{throw new Error('WorkoutActivity must never write');},removeItem:()=>{throw new Error('WorkoutActivity must never write');}};
}

test('sessions list Liftlog workouts and Bike Cardio rides, oldest first, with plain labels',()=>{
  const s=store({'liftlog.v1':{workouts:[{startedAt:at('2026-01-20T18:10:00+01:00'),finishedAt:at('2026-01-20T19:00:00+01:00'),routineName:'Push'}],
      activeWorkout:{startedAt:at('2026-01-21T09:00:00+01:00'),finishedAt:null}},
    'bike-cardio.state.v1':{history:[{startedAt:at('2026-01-21T07:30:00+01:00'),endedAt:at('2026-01-21T08:00:00+01:00'),config:{mode:'zone2'}},
      {startedAt:at('2026-01-19T07:00:00+01:00'),config:{mode:'sprint'}},{startedAt:at('2026-01-18T07:00:00+01:00'),config:{mode:'external'}}]}});
  assert.deepEqual(plain(A.sessions(s).map(x=>[x.app,new Date(x.at).toISOString(),x.label])),[
    ['bike-cardio','2026-01-18T06:00:00.000Z','Ride'],['bike-cardio','2026-01-19T06:00:00.000Z','Sprint ride'],['liftlog','2026-01-20T17:10:00.000Z','Lift workout'],
    ['bike-cardio','2026-01-21T06:30:00.000Z','Zone 2 ride'],['liftlog','2026-01-21T08:00:00.000Z','Lift workout']]);
  assert.equal(A.sessions(s)[3].end,at('2026-01-21T08:00:00+01:00'));assert.equal(A.sessions(s)[4].end,null,'a workout in progress has no end');
});

test('missing, broken or foreign data reads as no sessions and no check-in',()=>{
  for(const data of [{},{'liftlog.v1':'{not json','bike-cardio.state.v1':'null'},{'liftlog.v1':{workouts:'x',activeWorkout:5},'bike-cardio.state.v1':{history:[null,{startedAt:'yesterday'},{startedAt:-1}]}},
    {'checkin.state.v1':{entries:'x'}},{'checkin.state.v1':[1,2]}]){
    assert.deepEqual(plain(A.sessions(store(data))),[],JSON.stringify(data));
    assert.equal(A.hasCheckin(at('2026-01-21T09:00:00+01:00'),store(data)),false,JSON.stringify(data));
  }
  assert.deepEqual(plain(A.sessions(null)),[]);assert.equal(A.hasCheckin(Date.now(),null),false);
  const throwing={getItem(){throw new Error('blocked');}};
  assert.deepEqual(plain(A.sessions(throwing)),[],'blocked storage reads as empty');
});

test('a check-in counts for the day it belongs to under Check-in’s day change time',()=>{
  const s=store({'checkin.state.v1':{settings:{dayStart:'04:00'},entries:[{day:'2026-01-20',values:{mood:3}}]}});
  assert.equal(A.hasCheckin(at('2026-01-20T22:00:00+01:00'),s),true);
  assert.equal(A.hasCheckin(at('2026-01-21T03:30:00+01:00'),s),true,'before 04:00 still counts toward the evening before');
  assert.equal(A.hasCheckin(at('2026-01-21T04:00:00+01:00'),s),false);
  const late=store({'checkin.state.v1':{settings:{dayStart:'02:00'},entries:[{day:'2026-01-20'}]}});
  assert.equal(A.hasCheckin(at('2026-01-21T03:30:00+01:00'),late),false,'a 02:00 day change moves the boundary');
  const bad=store({'checkin.state.v1':{settings:{dayStart:'4am'},entries:[{day:'2026-01-20'}]}});
  assert.equal(A.hasCheckin(at('2026-01-21T03:30:00+01:00'),bad),true,'an invalid day change time falls back to 04:00');
  assert.equal(A.checkinDay(at('2026-03-29T03:30:00+02:00'),'04:00'),'2026-03-28','across the DST change');
});
