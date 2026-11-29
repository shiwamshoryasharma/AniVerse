// Live download probe across configured sources (see test/e2e/drivers/download-probe.cjs).
//   node test/e2e/download-probe.mjs [source-id ...]      PROBE_ID=204389 PROBE_EP=4 PROBE_WATCH_MS=25000
import { runDriver } from './native.mjs';
const code = await runDriver('test/e2e/drivers/download-probe.cjs', {
  env: { PROBE_SOURCES: process.argv.slice(2).join('') ? process.argv.slice(2).join(',') : '' },
  profile: 'download-probe-profile',
});
process.exit(code);
