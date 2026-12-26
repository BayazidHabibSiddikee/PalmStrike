import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mediaAccessIssue } from '../src/input/mediaAccess.ts';

test('insecure contexts explain the deployment requirement for both devices', () => {
  for (const kind of ['camera', 'microphone'] as const) {
    assert.match(mediaAccessIssue(kind, { secure: false, available: false })!, /HTTPS or localhost/);
  }
});

test('embedded permission restrictions are distinguished from missing browser support', () => {
  for (const kind of ['camera', 'microphone'] as const) {
    assert.match(mediaAccessIssue(kind, { secure: true, available: true, policyAllows: false })!,
      /permissions policy.*embedding page/);
    assert.match(mediaAccessIssue(kind, { secure: true, available: false })!, /unavailable in this browser/);
    assert.equal(mediaAccessIssue(kind, { secure: true, available: true }), null);
    assert.equal(mediaAccessIssue(kind, { secure: true, available: true, policyAllows: true }), null);
  }
});
