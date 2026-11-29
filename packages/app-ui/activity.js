/* Activity across apps on this device. All apps share one site, so each can
   read the others' saved data in this browser's storage. Reads only: every
   app stays the only writer of its own keys. Each reader takes a few fields it
   understands and skips anything else, so another app's schema changes cannot
   break the reader's app. Plain facts only: what happened and when. */
/* exported WorkoutActivity */
const WorkoutActivity = (()=>{
  const KEYS = {liftlog:'liftlog.v1', bike:'bike-cardio.state.v1', checkin:'checkin.state.v1'};
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  function read(store, key){
    try{const raw = store.getItem(key);return raw ? JSON.parse(raw) : null;}catch{return null;}
  }
  const ms = value => Number.isSafeInteger(value) && value > 0 ? value : null;
  const list = value => Array.isArray(value) ? value : [];
  const RIDES = {zone2:'Zone 2 ride', sprint:'Sprint ride', external:'Ride'};
  /* Workouts and rides, oldest first: {app, at, end, label}. A Liftlog
     workout in progress counts from its start. */
  function sessions(store = globalThis.localStorage){
    if (!store) return [];
    const out = [], lift = read(store, KEYS.liftlog), bike = read(store, KEYS.bike);
    for (const w of [...list(lift?.workouts), lift?.activeWorkout]){
      const at = ms(w?.startedAt);
      if (at) out.push({app:'liftlog', at, end:ms(w.finishedAt), label:'Lift workout'});
    }
    for (const ride of list(bike?.history)){
      const at = ms(ride?.startedAt);
      if (at) out.push({app:'bike-cardio', at, end:ms(ride.endedAt), label:RIDES[ride.config?.mode] || 'Ride'});
    }
    return out.sort((a, b) => a.at - b.at);
  }
  /* Check-in days follow Check-in's own day change time (04:00 by default):
     before it, a moment belongs to the previous day. */
  const pad = n => String(n).padStart(2, '0');
  function checkinDay(at, dayStart){
    const d = new Date(at);
    if (pad(d.getHours()) + ':' + pad(d.getMinutes()) < dayStart) d.setDate(d.getDate() - 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  // True when Check-in holds a check-in for the day that "now" falls on.
  function hasCheckin(now = Date.now(), store = globalThis.localStorage){
    const checkin = store ? read(store, KEYS.checkin) : null;
    const dayStart = TIME.test(checkin?.settings?.dayStart) ? checkin.settings.dayStart : '04:00', day = checkinDay(now, dayStart);
    return list(checkin?.entries).some(e => e?.day === day);
  }
  return {KEYS, sessions, hasCheckin, checkinDay};
})();
