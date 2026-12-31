/* Checks a templates file before any of it is used. The import saves what the
   file says or refuses the file: the message names the template or plan, the
   exercise and the field. Two parts of a valid file can be left out, and the
   preview says so: an exercise nobody defines, and a planned set of a type this
   app does not know. */
/* exported LiftlogRoutineFile */
const LiftlogRoutineFile = {
  check(obj, { limits, setTypes, setPlanMax, rest, units, groups, instructionsMax, validId, validDay, fitLoadMode }){
    const fail = message => { throw new Error(message); };
    const given = v => v !== undefined && v !== null;
    const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
    const text = (v, where) => { if (given(v) && typeof v !== 'string') fail(where + ' must be text.'); };
    const id = (v, where) => { if (given(v) && !validId(v)) fail(where + ' must be text without control characters.'); };
    const flag = (v, where) => { if (given(v) && typeof v !== 'boolean') fail(where + ' must be true or false.'); };
    const oneOf = (v, list, where) => { if (given(v) && !list.includes(v)) fail(where + ' must be one of ' + list.join(', ') + '.'); };
    const whole = (v, [low, high], where) => {
      if (given(v) && !(Number.isInteger(v) && v >= low && v <= high)) fail(where + ' must be a whole number from ' + low + ' to ' + high + '.');
    };
    const load = (v, where) => { if (given(v) && !(Number.isFinite(v) && v >= 0)) fail(where + ' must be a number, 0 or higher.'); };
    const range = (e, where) => {
      for (const key of ['reps', 'repsMin', 'repsMax']) whole(e[key], limits.reps, where + ' ' + key);
      const low = e.repsMin ?? e.reps, high = e.repsMax ?? e.reps;
      if (given(low) && given(high) && low > high) fail(where + ' repsMax must not be below repsMin.');
    };

    const routines = Array.isArray(obj) ? obj : isObject(obj) ? obj.routines : null;
    if (!Array.isArray(routines) || !routines.length) fail('There are no templates or plans in this file.');

    if (given(obj.exercises) && !Array.isArray(obj.exercises)) fail('exercises must be a list.');
    const exerciseIds = new Set();
    (obj.exercises || []).forEach((ex, i) => {
      const at = 'exercises, entry ' + (i + 1);
      if (!isObject(ex)) fail(at + ' must be an object.');
      if (typeof ex.name !== 'string' || !ex.name.trim()) fail(at + ': name is required.');
      const where = 'Exercise “' + ex.name.trim() + '”:';
      id(ex.id, where + ' id');
      if (given(ex.id) && exerciseIds.has(ex.id)) fail(where + ' id “' + ex.id + '” is used twice.');
      exerciseIds.add(ex.id);
      oneOf(ex.unit, units, where + ' unit');
      oneOf(ex.loadMode, ['total', 'per_hand', 'machine_stack', 'bodyweight_added', 'duration'], where + ' loadMode');
      if (given(ex.loadMode) && fitLoadMode(ex.loadMode, ex.unit || 'kg') !== ex.loadMode)
        fail(where + ' loadMode “' + ex.loadMode + '” does not fit unit “' + (ex.unit || 'kg') + '”.');
      if (ex.group !== '') oneOf(ex.group, groups, where + ' group');
      for (const key of ['category', 'movementFamily', 'equipmentKey', 'notes', 'instructions', 'url']) text(ex[key], where + ' ' + key);
      if (ex.instructions && ex.instructions.length > instructionsMax) fail(where + ' instructions must be at most ' + instructionsMax + ' characters.');
      if (ex.url && !/^https?:\/\//i.test(ex.url.trim())) fail(where + ' url must start with http:// or https://.');
      for (const key of ['archived', 'straightSetsOnly', 'unilateral']) flag(ex[key], where + ' ' + key);
    });

    const setPlan = (list, where) => {
      if (!Array.isArray(list)) fail(where + ' setPlan must be a list.');
      if (list.length > setPlanMax) fail(where + ' setPlan must have at most ' + setPlanMax + ' sets.');
      let work = 0;
      list.forEach((e, i) => {
        const at = where + ' setPlan set ' + (i + 1);
        if (!isObject(e)) fail(at + ' must be an object.');
        if (typeof e.type !== 'string' || !e.type) fail(at + ' type is required.');
        if (!setTypes.includes(e.type)) return;
        load(e.weight, at + ' weight');
        range(e, at);
        if (e.type === 'warmup') whole(e.restSec, rest, at + ' restSec');
        else { whole(e.targetRir, [0, 10], at + ' targetRir'); work++; }
      });
      if (work < 1 || work > limits.sets[1]) fail(where + ' setPlan must have 1 to ' + limits.sets[1] + ' sets that are not warm-ups.');
    };

    const routineIds = new Set();
    routines.forEach((r, i) => {
      const entry = 'Template or plan ' + (i + 1);
      if (!isObject(r)) fail(entry + ' must be an object.');
      if (typeof r.name !== 'string' || !r.name.trim()) fail(entry + ': name is required.');
      const where = '“' + r.name.trim() + '”:';
      id(r.id, where + ' id');
      if (given(r.id) && routineIds.has(r.id)) fail(where + ' id “' + r.id + '” is used twice.');
      routineIds.add(r.id);
      flag(r.plan, where + ' plan');
      if (given(r.plannedFor)){
        if (!validDay(r.plannedFor)) fail(where + ' plannedFor must be a date such as 2030-01-15.');
        if (r.plan !== true) fail(where + ' plannedFor needs "plan": true.');
      }
      if (given(r.keptSupersets) && !(Array.isArray(r.keptSupersets) && r.keptSupersets.every(k => typeof k === 'string')))
        fail(where + ' keptSupersets must be a list of texts.');
      if (!Array.isArray(r.items) || !r.items.length) fail(where + ' items must list at least one exercise.');
      const pairs = new Map();
      r.items.forEach((it, j) => {
        const at = '“' + r.name.trim() + '”, exercise ' + (j + 1) + ':';
        if (!isObject(it)) fail(at + ' must be an object.');
        id(it.id, at + ' id');
        if (!validId(it.exerciseId)) fail(at + ' exerciseId is required.');
        whole(it.sets, limits.sets, at + ' sets');
        range(it, at);
        whole(it.targetRir, [0, 10], at + ' targetRir');
        load(it.weight, at + ' weight');
        whole(it.implementCount, [1, 10], at + ' implementCount');
        for (const key of ['eitherOf', 'supersetOf']){
          text(it[key], at + ' ' + key);
          if (it[key]) pairs.set(key + ' “' + it[key] + '”', [...(pairs.get(key + ' “' + it[key] + '”') || []), it.exerciseId]);
        }
        if (it.eitherOf && it.supersetOf) fail(at + ' use eitherOf or supersetOf, not both.');
        if (given(it.setPlan)) setPlan(it.setPlan, at);
      });
      for (const [key, ids] of pairs)
        if (ids.length !== 2 || ids[0] === ids[1]) fail(where + ' ' + key + ' must be on exactly two different exercises.');
    });
    return routines;
  }
};
