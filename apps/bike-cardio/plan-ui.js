/* Planned sessions on the Workout screen: a list sorted by date and order,
   the shared import dialog (WorkoutPlanImport), and a details view that shows a
   plan as its phase table. Choosing a plan only sets up the next ride. */
/* exported BikePlanUI */
const BikePlanUI = {
  mount(host, options) {
    const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter(c => c != null)); return node; };
    const clock = ms => { const s = Math.round(ms / 1000); return s % 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s / 60} min`; };
    const span = ms => ms < 60000 ? `${Math.round(ms / 1000)} s` : clock(ms);
    const dateLabel = day => new Date(day + 'T00:00:00').toLocaleDateString(undefined, {weekday:'short', day:'numeric', month:'short'});
    const sorted = () => options.get().slice().sort((a, b) => (a.scheduledFor || '9999').localeCompare(b.scheduledFor || '9999') || (a.order ?? 999) - (b.order ?? 999) || a.name.localeCompare(b.name));
    function summary(plan) {
      const phases = BikePlans.expand(plan.steps), efforts = phases.filter(p => p.kind === 'effort').length, last = options.lastRidden(plan.id);
      return [plan.scheduledFor && dateLabel(plan.scheduledFor), `${clock(BikePlans.minimumMs(phases))} minimum`, efforts && `${efforts} efforts`, last && `last ridden ${new Date(last).toLocaleDateString()}`].filter(Boolean).join(' · ');
    }
    const rule = a => ['Next effort', a.cadenceAbove != null && `+${a.add} if cadence goes above ${a.cadenceAbove}`, a.cadenceBelow != null && `−${a.subtract} if it falls below ${a.cadenceBelow} before ${a.beforeSeconds} s`].filter(Boolean).join(' ');
    // A plan for the shared preview: the coach's table, one row per phase, without the 5-second countdowns.
    function describe(plan) {
      const phases = BikePlans.expand(plan.steps), rows = phases.filter(p => p.kind !== 'ready'), notes = [];
      if (plan.noteHint) notes.push(`After the ride, write in the conditions note: ${plan.noteHint}.`);
      if (plan.conditions.length) notes.push('Conditions: ' + plan.conditions.map(c => c.value ? `${c.label} ${c.value}` : c.label).join(', ') + '.');
      if (phases.some(p => p.adjust)) notes.push('During each recovery the app asks for the resistance you used and how cadence went, then sets the next effort.');
      if (phases.some(p => p.check)) notes.push(`In the last ${BikePlans.CHECK_LEAD_MS / 1000} s of each step marked "Asks", the app asks the question and saves your answer with the step's average HR and watts.` + (phases.some(p => p.check?.onFail) ? ` A failed answer lowers the HR bands of later steps by ${-phases.find(p => p.check?.onFail).check.onFail.shiftBpm} bpm.` : '') + (plan.result === 'zone2Ceiling' ? ' After the ride, the last step passed before the first failed one proposes your zone 2 ceiling.' : ''));
      return {name:plan.name, meta:summary(plan) + '. HR-gated phases run until HR is low enough.', markdown:plan.notes, notes,
        details:'Phases', columns:['Phase', 'Time', 'Resistance', 'Target and cue'],
        rows:rows.map(p => [p.title,
          p.duration != null ? span(p.duration) : `HR ${p.gate === 'cool' ? 'below' : '≤'} ${p.gateBpm}, at least ${span(p.min)}`,
          p.res,
          [p.hr !== 'No target' && p.hr, p.rpm !== '—' && `${p.rpm} rpm`, p.cue, p.adjust && rule(p.adjust), p.check && `Asks: ${p.check.prompt}`].filter(Boolean).join(' · ')])};
    }
    function dialog(title) {
      const dlg = el('dialog', {className:'shared-dialog plan-dialog'}), heading = el('h2', {textContent:title});
      dlg.setAttribute('aria-label', title); dlg.append(heading); document.body.append(dlg);
      dlg.addEventListener('close', () => dlg.remove(), {once:true});
      return dlg;
    }
    // Same plan: the same name on the same day, or both without a day.
    const key = plan => plan.name.trim().toLowerCase() + '|' + (plan.scheduledFor || '');
    const content = plan => JSON.stringify(BikePlans.normalize({...plan, id:'same'}));
    const count = list => list.length === 1 ? '1 planned session' : `${list.length} planned sessions`;
    function openImport() {
      let plans, matches;
      WorkoutPlanImport.open({
        app:'bike-cardio', title:'Import planned sessions', count, format:() => BikePlans.FORMAT,
        hint:'Paste plans from your coaching chat, or choose a .json file.',
        returnFocus:() => document.getElementById('importPlan'),
        check(object) {
          plans = BikePlans.parse(object); matches = WorkoutPlanImport.pair(plans, options.get(), key);
          return {entries:plans.map((plan, i) => {
            const match = matches[i];
            // The same id is a new version of that plan; the same name can be a coincidence, so it keeps both.
            return {...describe(plan), match:match && {name:match.row.name, same:content(match.row) === content(plan), choice:match.by === 'id' ? 'replace' : 'copy'}};
          })};
        },
        save({actions}) {
          let rows = options.get().slice(); const saved = [], chosen = options.selected();
          const replaced = matches.filter((match, i) => actions[i] === 'replace').map(match => match.row.id);
          rows = rows.filter(row => !replaced.includes(row.id));
          plans.forEach((plan, i) => {
            if (actions[i] === 'skip') return;
            const id = actions[i] === 'replace' ? matches[i].row.id : rows.some(row => row.id === plan.id) || replaced.includes(plan.id) ? BikePlans.makeId() : plan.id;
            const name = WorkoutPlanImport.freeName(plan.name, next => rows.some(row => key(row) === key({...plan, name:next})), 80);
            const row = {...plan, id, name}; rows.push(row); saved.push(row);
          });
          if (rows.length > 50) return 'Keep at most 50 planned sessions. Delete old ones first.';
          if (!options.save(rows)) return 'Could not save. Your existing plans were kept.';
          // The next ride follows the new version of the plan it was set up from.
          const update = chosen && saved.find(row => row.id === chosen.id);
          if (update) options.select(update); else render();
          options.notify(saved.length === 1 ? `Imported ${saved[0].name}.` : `Imported ${count(saved)}.`);
          return '';
        }
      });
    }
    function openDetails(plan) {
      const dlg = dialog(plan.name), status = el('p', {className:'save-status', role:'status'});
      const name = el('input', {id:'planName', maxLength:80, value:plan.name}), date = el('input', {id:'planDate', type:'date', value:plan.scheduledFor || ''});
      const button = (text, cls, fn) => { const b = el('button', {type:'button', className:'btn ' + cls, textContent:text}); b.addEventListener('click', fn); return b; };
      const replace = updated => { if (!options.save(options.get().map(row => row.id === plan.id ? updated : row))) { status.textContent = 'Could not save. The plan was kept as it was.'; return false; } return true; };
      const actions = el('div', {className:'shared-actions'},
        button('Use for next ride', 'btn-primary', () => { dlg.close(); options.select(plan); }),
        button('Save name and date', '', () => {
          let updated; try { updated = BikePlans.normalize({...plan, name:name.value, scheduledFor:date.value || null}); } catch (error) { status.textContent = error.message; return; }
          if (replace(updated)) { dlg.close(); render(); options.notify('Plan updated.'); }
        }),
        button('Delete plan…', 'btn-danger', async () => {
          dlg.close();
          if (!await options.confirm(`Delete ${plan.name}?`, 'Rides already done with this plan keep their copy of it.', 'Delete', true)) return;
          if (!options.save(options.get().filter(row => row.id !== plan.id))) { options.notify('Could not delete the plan.'); return; }
          if (options.selected()?.id === plan.id) options.select(null);
          render(); options.notify('Plan deleted.');
        }),
        button('Close', '', () => dlg.close()));
      dlg.append(WorkoutPlanImport.entryNode(describe(plan)), el('div', {className:'grid'}, el('label', {className:'field', textContent:'Name'}, name), el('label', {className:'field', textContent:'Date'}, date)), actions, status);
      dlg.showModal();
    }
    function render() {
      const plans = sorted(), current = options.selected();
      const add = el('button', {type:'button', id:'importPlan', className:'btn', textContent:'Import plan'});
      add.addEventListener('click', openImport);
      const card = el('section', {className:'card', id:'plansCard'}, el('div', {className:'row'}, el('h2', {textContent:'Planned sessions'}), add));
      if (!plans.length) card.append(el('p', {className:'small', textContent:'No planned sessions.'}));
      const list = el('ul', {className:'plan-list'});
      for (const plan of plans) {
        const chosen = current?.id === plan.id && current.hash === plan.hash;
        const use = el('button', {type:'button', className:'btn' + (chosen ? ' btn-primary' : ''), textContent:chosen ? 'Selected' : 'Use'});
        use.setAttribute('aria-pressed', String(chosen)); use.setAttribute('aria-label', `${chosen ? 'Stop using' : 'Use'} ${plan.name}`);
        use.addEventListener('click', () => options.select(chosen ? null : plan));
        const info = el('button', {type:'button', className:'plan-info'}, el('strong', {textContent:plan.name}), el('span', {className:'small', textContent:summary(plan)}));
        info.setAttribute('aria-label', `Details for ${plan.name}`); info.addEventListener('click', () => openDetails(plan));
        list.append(el('li', {className:'plan-item' + (chosen ? ' is-selected' : '')}, info, use));
      }
      if (plans.length) card.append(list);
      host.replaceChildren(card);
    }
    render();
    return {render};
  }
};
