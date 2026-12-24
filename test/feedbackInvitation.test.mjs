import assert from 'node:assert/strict';
import test from 'node:test';

import { showFeedbackInvitation } from '../src/ui/feedbackInvitation.js';
import { claimVersionUpdateNotice } from '../src/core/versionUpdateNotice.js';
import { dismissStandalonePerformanceHint } from '../src/core/standalonePerformanceHint.js';

function openViewer(storage) {
  const button = new EventTarget();
  const invitation = {
    hidden: true,
    style: { setProperty() {} },
    querySelector: () => button,
    dismiss: () => button.dispatchEvent(new Event('click')),
  };
  showFeedbackInvitation(invitation, storage);
  return invitation;
}

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
  };
}

test('feedback expires at five seconds without saving a dismissal or ending other timers', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = createStorage();
  const first = openViewer(storage);
  let updateVisible = true;
  setTimeout(() => { updateVisible = false; }, 10000);
  t.mock.timers.tick(4999);
  assert.equal(first.hidden, false);
  t.mock.timers.tick(1);
  assert.equal(first.hidden, true);
  assert.equal(updateVisible, true);
  assert.equal(openViewer(storage).hidden, false);
  t.mock.timers.tick(5000);
  assert.equal(updateVisible, false);
});

test('only explicit dismissal persists across viewers and version changes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const storage = createStorage();
  dismissStandalonePerformanceHint(storage);
  assert.ok(claimVersionUpdateNotice(storage, '1'));
  const invitation = openViewer(storage);
  assert.equal(invitation.hidden, false);
  invitation.dismiss();
  assert.equal(invitation.hidden, true);
  assert.equal(openViewer(storage).hidden, true);
  assert.ok(claimVersionUpdateNotice(storage, '2'));
  assert.equal(openViewer(storage).hidden, true);
  assert.equal(openViewer(createStorage()).hidden, false);
});

test('storage failures still allow immediate dismissal in the current viewer', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  for (const storage of [null, blocked]) {
    const invitation = openViewer(storage);
    assert.equal(invitation.hidden, false);
    invitation.dismiss();
    assert.equal(invitation.hidden, true);
    assert.equal(openViewer(storage).hidden, false);
  }
});
