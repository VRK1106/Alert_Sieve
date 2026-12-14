// Tests for YOUR flap detection (src/services/flap.js). They are marked `todo` so they
// show up in the test output without failing. When you build flap.js, write the body
// of each test and remove `{ todo: true }`.
// Tip: ask Code0 to draft these, then check every expected number yourself.
import { test, before, after, beforeEach } from 'node:test';
import { startDb, stopDb, clearDb } from './helpers.js';

before(startDb);
after(stopDb);
beforeEach(clearDb);

test('a fingerprint that resolves 3 times in 30 minutes is marked flapping', { todo: true }, async () => {});
test('a fingerprint that resolves 3 times over 2 hours is not flapping', { todo: true }, async () => {});
test('flapping alerts do not open incidents', { todo: true }, async () => {});
