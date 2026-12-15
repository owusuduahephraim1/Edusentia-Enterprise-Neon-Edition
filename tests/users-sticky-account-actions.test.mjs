import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Users and Access binds only the final docked account actions', () => {
  const source = readFileSync(new URL('../frontend/parity-enterprise-workspaces.js', import.meta.url), 'utf8');
  const render = source.slice(source.indexOf('async function renderUsers('), source.indexOf('async function createPrivacyRequest('));
  const pending = render.indexOf('await Promise.all');
  assert.ok(pending > 0);
  for (const id of ['userAdd', 'userCredentials']) {
    const marker = 'id="' + id + '"';
    assert.equal(render.slice(0, pending).includes(marker), false);
    assert.equal(render.split(marker).length, 2);
    assert.ok(render.indexOf('byId("' + id + '").onclick') > render.indexOf(marker));
  }
});
