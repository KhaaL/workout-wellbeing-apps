/* Check-in model: tracked items, check-ins, validation, days and one check-in per day. No DOM. */
/* exported CheckinCore */
const CheckinCore = (() => {
  'use strict';
  const LIMITS = {items:200, entries:50000};
  // Today shows scale and symptom items. Number and tag items already validate,
  // so a later phase can show them without a schema change.
  const KINDS = ['scale', 'symptom', 'number', 'tag'];
  // Every scale and symptom score runs 1 to 5. A scale item says which end is
  // good ("better"), so colors mean the same thing on every item.
  const SCORES = 5, MOOD = ['Very low', 'Low', 'Okay', 'Good', 'Very good'];
  // Symptom values: 0 gone (recorded as over), 1 to 5 severity.
  // An item missing from a check-in is not recorded, which is different from 0.
  const SEVERITY = ['1', '2', '3', '4', '5'], LEVELS = ['Gone', ...SEVERITY];
  // A symptom recorded mild or worse within this many days stays ongoing until marked gone.
  const ONGOING_DAYS = 7;
  const TIME = /^([01]\d|2[0-3]):[0-5]\d$/, DATE = /^\d{4}-\d{2}-\d{2}$/, ID = /^[A-Za-z0-9._-]{1,100}$/;
  const fail = message => { throw new Error(message); };
  const text = (value, max, label) => {
    if (value == null) return '';
    if (typeof value !== 'string') fail(label + ' must be text.');
    return value.trim().slice(0, max);
  };

  function settings(raw = {}){
    if (!raw || typeof raw !== 'object') fail('Invalid Check-in settings.');
    const dayStart = raw.dayStart ?? '04:00';
    if (typeof dayStart !== 'string' || !TIME.test(dayStart)) fail('Day change time must be HH:MM.');
    return {dayStart};
  }

  function item(raw){
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !ID.test(raw.id)) fail('Invalid tracked item id.');
    if (!KINDS.includes(raw.kind)) fail('Unknown tracked item kind: ' + raw.kind);
    const name = text(raw.name, 60, 'Item name');
    if (!name) fail('Tracked items need a name.');
    const out = {id:raw.id, kind:raw.kind, name, pinned:raw.pinned !== false, archived:raw.archived === true};
    if (raw.kind === 'scale'){
      const better = raw.better ?? 'high';
      if (!['high', 'low'].includes(better)) fail('Invalid scale direction for ' + name + '.');
      Object.assign(out, {better, unit:text(raw.unit, 12, 'Unit')});
      for (const [key, max] of [['options', 8], ['words', 20]]){
        if (raw[key] == null) continue;
        if (!Array.isArray(raw[key]) || raw[key].length !== SCORES) fail('A scale needs ' + SCORES + ' ' + key + ' for ' + name + '.');
        out[key] = raw[key].map(v => text(v, max, 'Scale label') || fail('Empty scale label for ' + name + '.'));
      }
    }
    if (raw.kind === 'number'){
      const unit = text(raw.unit, 12, 'Unit'), min = raw.min ?? 0, max = raw.max ?? 24, step = raw.step ?? 0.5;
      if (![min, max, step].every(Number.isFinite) || min >= max || step <= 0) fail('Invalid number range for ' + name + '.');
      Object.assign(out, {unit, min, max, step});
    }
    return out;
  }

  // A scale 1 to 5, a symptom 0 (gone) to 5, a number in its range, a tag as true.
  function valid(it, value){
    if (it.kind === 'scale') return Number.isSafeInteger(value) && value >= 1 && value <= SCORES;
    if (it.kind === 'symptom') return Number.isSafeInteger(value) && value >= 0 && value <= SCORES;
    if (it.kind === 'number') return Number.isFinite(value) && value >= it.min && value <= it.max;
    return value === true;
  }

  function entry(raw, items){
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !ID.test(raw.id)) fail('Invalid check-in id.');
    if (!Number.isSafeInteger(raw.at) || raw.at < 1 || raw.at > 8640000000000000) fail('Invalid check-in time.');
    if (typeof raw.day !== 'string' || !DATE.test(raw.day)) fail('Invalid check-in day.');
    if (!raw.values || typeof raw.values !== 'object' || Array.isArray(raw.values)) fail('Invalid check-in values.');
    const values = {};
    for (const [id, value] of Object.entries(raw.values)){
      const it = items.get(id);
      if (!it) fail('A check-in refers to an unknown item.');
      if (!valid(it, value)) fail('Invalid value for ' + it.name + '.');
      values[id] = value;
    }
    const note = text(raw.note, 1000, 'Note');
    if (!Object.keys(values).length && !note) fail('A check-in holds no values.');
    // Start times: "HH:MM" per symptom recorded at 1 or worse that day.
    const times = {};
    if (raw.times != null){
      if (typeof raw.times !== 'object' || Array.isArray(raw.times)) fail('Invalid symptom start times.');
      for (const [id, time] of Object.entries(raw.times)){
        if (!(values[id] >= 1) || items.get(id).kind !== 'symptom') fail('A start time needs a symptom recorded that day.');
        if (typeof time !== 'string' || !TIME.test(time)) fail('Start times must be HH:MM.');
        times[id] = time;
      }
    }
    return {id:raw.id, at:raw.at, day:raw.day, values, times, note};
  }

  // Rebuilds state from known fields only, so stray fields never reach storage.
  function state(raw){
    if (!Array.isArray(raw.items) || !Array.isArray(raw.entries)) fail('Not a valid Check-in backup.');
    const items = new Map(), names = new Set();
    for (const row of raw.items){
      const it = item(row);
      if (items.has(it.id)) fail('Duplicate tracked item id.');
      const key = it.kind + ':' + it.name.toLowerCase();
      if (!it.archived && names.has(key)) fail('Two tracked items share the name ' + it.name + '.');
      if (!it.archived) names.add(key);
      items.set(it.id, it);
    }
    // One check-in per day. Several rows for one day (from versions that kept a
    // check-in per sitting) merge in time order: later values win, notes join.
    const ids = new Set(), byDay = new Map();
    raw.entries.map(row => {
      const e = entry(row, items);
      if (ids.has(e.id)) fail('Duplicate check-in id.');
      ids.add(e.id);
      return e;
    }).sort((a, b) => a.at - b.at).forEach(e => {
      const kept = byDay.get(e.day);
      if (!kept){ byDay.set(e.day, e); return; }
      Object.assign(kept.values, e.values);Object.assign(kept.times, e.times);
      for (const id of Object.keys(kept.times)) if (!(kept.values[id] >= 1)) delete kept.times[id];
      kept.note = [kept.note, e.note].filter(Boolean).join('\n').slice(0, 1000);
      kept.at = e.at;
    });
    const entries = [...byDay.values()].sort((a, b) => a.day < b.day ? -1 : 1);
    return {settings:settings(raw.settings), items:[...items.values()], entries};
  }

  const LEVEL_WORDS = ['None', 'Mild', 'Moderate', 'High', 'Severe'];
  const DEFAULTS = [
    {id:'sleep-hours', kind:'scale', name:'Sleep hours', better:'high', unit:'h', options:['<4', '4-5', '5-6', '6-7', '>7']},
    {id:'sleep-quality', kind:'scale', name:'Sleep quality', better:'high', words:['Very poor', 'Poor', 'Okay', 'Good', 'Very good']},
    {id:'mood', kind:'scale', name:'Mood', better:'high', words:MOOD},
    {id:'soreness', kind:'scale', name:'Soreness', better:'low', words:LEVEL_WORDS},
    {id:'fatigue', kind:'scale', name:'Fatigue', better:'low', words:LEVEL_WORDS},
    {id:'headache', kind:'symptom', name:'Headache'}, {id:'anxiety', kind:'symptom', name:'Anxiety'},
    {id:'low-mood', kind:'symptom', name:'Low mood'}, {id:'nausea', kind:'symptom', name:'Nausea'}];
  const defaults = () => DEFAULTS.map(d => item({...d, pinned:true, archived:false}));
  /* Color tone 1 (worst, red) to 5 (best, green), whichever end the item calls
     good. Symptoms are worse when higher. Gone and unknown values get no tone. */
  function tone(it, value){
    if (!Number.isSafeInteger(value) || value < 1 || value > SCORES) return 0;
    if (it.kind === 'scale') return it.better === 'low' ? SCORES + 1 - value : value;
    if (it.kind === 'symptom') return SCORES + 1 - value;
    return 0;
  }

  /* Days: before the change time (04:00 by default) a check-in belongs to the previous day. */
  const pad = n => String(n).padStart(2, '0');
  const localDate = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const localTime = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  function dayFor(now, dayStart = '04:00'){
    const d = new Date(now);
    if (localTime(d) < dayStart) d.setDate(d.getDate() - 1);
    return localDate(d);
  }
  function shiftDate(date, days){ const d = new Date(date + 'T12:00:00'); d.setDate(d.getDate() + days); return localDate(d); }

  /* One check-in per day. Every tap edits the check-in of the day on screen,
     today or an earlier day, and starts it when needed. "at" is the last edit. */
  const entryFor = (s, day) => s.entries.find(e => e.day === day) || null;
  function open(s, day, now, newId){
    if (typeof day !== 'string' || !DATE.test(day)) fail('Invalid check-in day.');
    let e = entryFor(s, day);
    if (e) return e;
    if (s.entries.length >= LIMITS.entries) fail('The log holds the maximum of ' + LIMITS.entries + ' check-ins.');
    e = {id:newId(), at:now, day, values:{}, times:{}, note:''};
    const index = s.entries.findIndex(x => x.day > day);
    s.entries.splice(index < 0 ? s.entries.length : index, 0, e);
    return e;
  }
  // Sets or clears one value on a day's check-in. A check-in left with no values
  // and no note is removed. Returns the entry or null.
  function setValue(s, itemId, value, day, now, newId){
    const it = s.items.find(i => i.id === itemId);
    if (!it) fail('Unknown tracked item.');
    if (value != null && !valid(it, value)) fail('Invalid value for ' + it.name + '.');
    if (value == null && !entryFor(s, day)) return null;
    const e = open(s, day, now, newId);
    if (value == null) delete e.values[itemId]; else e.values[itemId] = value;
    if (!(value >= 1)) delete e.times[itemId];
    e.at = now;
    return prune(s, e);
  }
  // Sets or clears when a symptom started on a day. The symptom must be
  // recorded at 1 or worse that day.
  function setStart(s, itemId, time, day, now){
    const e = entryFor(s, day);
    if (!(e?.values[itemId] >= 1)) fail('Record a score first.');
    if (time == null || time === ''){ delete e.times[itemId]; e.at = now; return e; }
    if (typeof time !== 'string' || !TIME.test(time)) fail('Enter a time as HH:MM.');
    e.times[itemId] = time;e.at = now;
    return e;
  }
  const startOf = (s, itemId, day) => entryFor(s, day)?.times[itemId] || null;
  function setNote(s, note, day, now, newId){
    const clean = text(note, 1000, 'Note');
    if (!clean && !entryFor(s, day)) return null;
    const e = open(s, day, now, newId);
    e.note = clean;e.at = now;
    return prune(s, e);
  }
  function prune(s, e){
    if (Object.keys(e.values).length || e.note) return e;
    s.entries.splice(s.entries.indexOf(e), 1);
    return null;
  }

  /* Ongoing symptoms on a day: the latest record in the ONGOING_DAYS before it
     is 1 or worse. Derived on every read, so no episode record can disagree
     with the check-ins. */
  function ongoing(s, day){
    const from = shiftDate(day, -ONGOING_DAYS), before = s.entries.filter(e => e.day >= from && e.day < day), values = entryFor(s, day)?.values || {}, out = [];
    for (const it of s.items){
      if (it.kind !== 'symptom' || it.archived) continue;
      const last = before.findLast(e => it.id in e.values);
      if (last && last.values[it.id] >= 1) out.push({item:it, ongoing:true, value:values[it.id]});
    }
    return out;
  }
  /* Symptom rows on a day: every symptom that is ongoing or recorded that day,
     in list order. A row's scores never remove it; only an explicit remove
     clears its value, so trying scores is safe. */
  function symptomRows(s, day){
    const values = entryFor(s, day)?.values || {}, byId = new Map(ongoing(s, day).map(o => [o.item.id, o]));
    return s.items.filter(it => it.kind === 'symptom' && (byId.has(it.id) || it.id in values))
      .map(it => byId.get(it.id) || {item:it, ongoing:false, value:values[it.id]});
  }

  /* Symptom history: every day a symptom was recorded, latest first, with the
     number of days it was 1 or worse. Pass no id for every symptom with a
     record, in list order; archived symptoms keep their history. */
  function symptomHistory(s, itemId){
    const out = [];
    for (const it of s.items){
      if (it.kind !== 'symptom' || (itemId && it.id !== itemId)) continue;
      const days = s.entries.filter(e => it.id in e.values).map(e => ({day:e.day, value:e.values[it.id], start:e.times[it.id] || null})).reverse();
      if (days.length || itemId) out.push({item:it, days, present:days.filter(d => d.value >= 1).length});
    }
    return out;
  }

  /* Items. */
  // Items added from Today are unpinned: they show while recorded or ongoing.
  function addItem(s, {kind, name, pinned = true}, id){
    const clean = text(name, 60, 'Name');
    if (!clean) fail('Enter a name.');
    if (kind !== 'symptom') fail('Only symptoms can be added.');
    if (s.items.length >= LIMITS.items) fail('The list holds the maximum of ' + LIMITS.items + ' items.');
    const same = s.items.find(i => i.kind === kind && i.name.toLowerCase() === clean.toLowerCase());
    if (same && !same.archived) fail(clean + ' is already tracked.');
    if (same){ same.archived = false; same.pinned = pinned; same.name = clean; return same; }
    const it = {id, kind, name:clean, pinned, archived:false};
    s.items.push(it);
    return it;
  }
  function renameItem(s, itemId, name){
    const it = s.items.find(i => i.id === itemId), clean = text(name, 60, 'Name');
    if (!it) fail('Unknown tracked item.');
    if (!clean) fail('Enter a name.');
    if (s.items.some(i => i !== it && !i.archived && i.kind === it.kind && i.name.toLowerCase() === clean.toLowerCase())) fail(clean + ' is already tracked.');
    it.name = clean;
    return it;
  }
  function archiveItem(s, itemId, archived){
    const it = s.items.find(i => i.id === itemId);
    if (!it) fail('Unknown tracked item.');
    if (!archived && s.items.some(i => i !== it && !i.archived && i.kind === it.kind && i.name.toLowerCase() === it.name.toLowerCase())) fail(it.name + ' is already tracked.');
    it.archived = archived;
    return it;
  }
  const visible = (s, kind) => s.items.filter(i => i.kind === kind && i.pinned && !i.archived);
  const findActive = (s, kind, name) => s.items.find(i => i.kind === kind && !i.archived && i.name.toLowerCase() === String(name).trim().toLowerCase()) || null;

  /* Reading. */
  // The text on a scale button: its option, or the score itself.
  const option = (it, value) => it.options ? it.options[value - 1] : String(value);
  function label(it, value){
    if (it.kind === 'scale') return it.options ? option(it, value) + (it.unit ? ' ' + it.unit : '') : value + '/' + SCORES + (it.words ? ' ' + it.words[value - 1] : '');
    if (it.kind === 'symptom') return value === 0 ? 'gone' : value + '/' + SCORES;
    if (it.kind === 'number') return value + (it.unit ? ' ' + it.unit : '');
    return '';
  }
  // Scales first, then symptoms by severity, then the rest, each in list order.
  function parts(s, e){
    const rank = it => ({scale:0, symptom:1, number:2, tag:3})[it.kind];
    return s.items.filter(it => it.id in e.values)
      .sort((a, b) => rank(a) - rank(b) || (a.kind === 'symptom' ? e.values[b.id] - e.values[a.id] : 0) || s.items.indexOf(a) - s.items.indexOf(b))
      .map(it => ({item:it, value:e.values[it.id], text:(it.name + ' ' + label(it, e.values[it.id]) + (e.times?.[it.id] ? ' from ' + e.times[it.id] : '')).trim()}));
  }
  const describe = (s, e) => parts(s, e).map(p => p.text).join(', ');
  const days = s => s.entries.map(e => e.day).reverse();

  /* A day's state as plain text to paste elsewhere. Items not recorded that day are left out. */
  function dayState(s, day){
    const e = entryFor(s, day), latest = new Map(Object.entries(e?.values || {})), notes = e?.note ? [e.note] : [];
    const recorded = kind => s.items.filter(it => it.kind === kind && latest.has(it.id)).map(it => ({item:it, value:latest.get(it.id), start:e.times[it.id] || null}));
    const symptoms = recorded('symptom').sort((a, b) => b.value - a.value);
    return {day, scales:recorded('scale'), symptoms, notes};
  }
  function dayText(s, day){
    const st = dayState(s, day), lines = [day];
    for (const {item:it, value} of st.scales) lines.push(it.name + ': ' + label(it, value));
    if (st.symptoms.length) lines.push('Symptoms: ' + st.symptoms.map(({item:it, value, start}) => it.name + ' ' + label(it, value) + (start ? ' from ' + start : '')).join(', '));
    for (const note of st.notes) lines.push('Note: ' + note.replace(/\s+/g, ' '));
    return lines.join('\n');
  }

  return {LIMITS, KINDS, SCORES, MOOD, tone, option, dayState, dayText, SEVERITY, LEVELS, ONGOING_DAYS, ongoing, findActive, settings, item, state, defaults, valid, dayFor, shiftDate, localDate, localTime,
    entryFor, setValue, setStart, startOf, setNote, symptomRows, symptomHistory, addItem, renameItem, archiveItem, visible, label, parts, describe, days};
})();
