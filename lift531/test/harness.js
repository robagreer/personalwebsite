/* Loads the app's pure logic into a sandbox with DOM stubs, so the program model
   can be tested in Node without a browser. Everything from the boot section down
   is cut off, since that part only wires up the page. */
const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(require('path').join(__dirname, '..', 'app.js'), 'utf8');
const cut = src.indexOf('/* ============================================================ 19. THEME + BOOT */');
const body = src.slice(0, cut);

const store = {};
const noop = () => {};
const ctx = {
  console,
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  document: {
    addEventListener: noop,
    getElementById: (id) => (id === 'view'
      ? { innerHTML: '', classList: { add: noop, remove: noop, toggle: noop }, offsetWidth: 1 }
      : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop }, addEventListener: noop, appendChild: noop, remove: noop }),
    body: { classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, appendChild: noop },
  },
  window: { addEventListener: noop, scrollTo: noop, scrollY: 0 },
  navigator: {},
  location: { hash: '#/today' },
  setInterval: () => 0,
  clearInterval: noop,
  setTimeout: noop,
  alert: noop,
  confirm: () => true,
  prompt: () => null,
  Blob: function () {},
  FileReader: function () {},
  URL: { createObjectURL: () => '', revokeObjectURL: noop },
  Date,
  Math,
  JSON,
  Object,
  Array,
  Number,
  String,
  Set,
  Boolean,
  Error,
  isNaN,
  parseInt,
  parseFloat,
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(body + '\n;globalThis.__api = { LIFTS, LIFT, WEEKS, UNITS, SESSIONS_PER_CYCLE, e1rm, repsToBeat, plateText, plateBreakdown, roundLoad, buildSession, currentPosition, nextPosition, positionAt, globalIndex, finishSession, rollCycle, increment, bestE1rm, switchUnits, get state(){return state;}, set state(v){state=v;} };', ctx, { filename: 'app.js' });

module.exports = ctx.__api;
