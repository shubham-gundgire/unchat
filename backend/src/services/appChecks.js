// The planner can describe small, repeatable examples, never executable code.
// Each example starts from a new app and uses only controls on its current screen.
const field = /^\$[a-zA-Z_]\w{0,62}$/;
const scalar = x => (typeof x === 'string' && x.length <= 80) || Number.isFinite(x) || typeof x === 'boolean';

function appChecks(raw) {
  if (!Array.isArray(raw)) return [];
  const checks = [];
  for (const c of raw.slice(0, 4)) {
    if (typeof c?.state !== 'string' || !field.test(c.state) || !Array.isArray(c.steps) ||
        !c.steps.length || c.steps.length > 5) continue;
    const steps = c.steps.map(step => {
      if (typeof step === 'string' && step.trim() && step.length <= 40) return step.trim();
      if (typeof step?.field === 'string' && field.test(step.field) && scalar(step.value))
        return { field: step.field, value: step.value };
    });
    if (steps.includes(undefined)) continue;
    const check = { steps, state: c.state };
    if (scalar(c.equals)) check.equals = c.equals;
    else if (Number.isSafeInteger(c.length) && c.length >= 0 && c.length <= 10000) check.length = c.length;
    else continue;
    if (!checks.some(x => JSON.stringify(x) === JSON.stringify(check))) checks.push(check);
    if (checks.length === 2) break;
  }
  return checks;
}

const normalize = s => s.replace(/\([^()]* icon\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Re-read targets after every render. A previous action may have opened a
// popup, replaced the list or changed the action attached to the same label.
async function runCheck(check, screen) {
  const trail = [];
  for (const step of check.steps) {
    const { targets, view } = screen();
    const tap = typeof step === 'string';
    const matches = targets.filter(t => tap
      ? t.kind === 'tap' && normalize(t.label) === normalize(step)
      : (t.kind === 'type' || (t.kind === 'set' && t.values.includes(step.value))) && '$' + t.name === step.field);
    const name = tap ? JSON.stringify(step) : step.field;
    const where = trail.length ? ' after ' + trail.join(' → ') : ' on the first screen';
    if (matches.length !== 1)
      return 'Expected one ' + (tap ? 'button ' : 'input ') + name + where + ', found ' + matches.length + '. Use the planned label and wire its action.';
    const [target] = matches;
    if (tap) {
      await view.triggerAction('', undefined, target.plan);
    } else {
      view.setFieldValue(undefined, 'control', step.field, step.value);
    }
    trail.push(name);
  }
  const { view } = screen();
  const held = view.store.getSnapshot()[check.state];
  const value = held && typeof held === 'object' && 'componentType' in held ? held.value : held;
  const length = 'length' in check;
  const ok = length ? Array.isArray(value) && value.length === check.length : value === check.equals;
  if (ok) return;
  const want = length ? 'a list of length ' + check.length : JSON.stringify(check.equals);
  const actual = Array.isArray(value) ? 'list of length ' + value.length : String(JSON.stringify(value)).slice(0,80);
  return 'After ' + trail.join(' → ') + ', expected ' + check.state + ' to be ' + want + ', got ' + actual + '. Correct the underlying action and its visible result.';
}

module.exports = { appChecks, runCheck };
