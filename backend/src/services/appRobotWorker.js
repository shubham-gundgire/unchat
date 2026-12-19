/**
 * Runs the robot tester in a worker thread (see appRobot.testAppIsolated), so a
 * generated app that never settles cannot block the server's event loop.
 */
const { parentPort } = require('worker_threads');
const { testApp } = require('./appRobot');

parentPort.on('message', async ({ id, code, opts }) => {
  try {
    const result = await testApp(code, opts);
    parentPort.postMessage({ id, result });
  } catch (err) {
    parentPort.postMessage({ id, error: String(err?.message || err) });
  }
});
