// Checks when the Studio shows a browser notification (web/src/lib/browserNotify.js → jobNotification).
// Run: node scripts/browser-notify-test.js
import { jobNotification } from '../web/src/lib/browserNotify.js';

let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};
const j = (status, version = 0, extra = {}) => ({ id: 'job-12345678', status, version, ...extra });

check('no notification on first load', jobNotification(null, j('done', 1)) === null);
check('first edit ready', /ready/.test(jobNotification(j('running'), j('done', 1))?.title));
check('revision ready names the version', /Version 2/.test(jobNotification(j('running', 1), j('done', 2))?.title));
check('needs approval', /needs you/.test(jobNotification(j('running'), j('awaiting_approval'))?.title));
check('approval only once', jobNotification(j('awaiting_approval'), j('awaiting_approval')) === null);
check('error uses the job error text', jobNotification(j('running'), j('error', 0, { error: 'Boom' }))?.body === 'Boom');
check('progress updates are quiet', jobNotification(j('running'), j('running')) === null);
check('done again without a new version is quiet', jobNotification(j('done', 1), j('done', 1)) === null);
check('switching to another job is quiet', jobNotification({ ...j('running'), id: 'other-12345678' }, j('done', 1)) === null);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll browser notification checks passed');
process.exit(failed ? 1 : 0);
