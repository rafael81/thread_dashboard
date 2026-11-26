"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const identity = require("../lib/x-account-identity");

function withEnv(env, run) {
  const keys = ["X_HANDLE", "X_PERSONA_NAME", "X_USER_ID"];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  Object.assign(process.env, env);
  try { run(); } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test("defaults keep the original @terafabXai identity", () => withEnv({}, () => {
  assert.equal(identity.xHandle(), "terafabXai");
  assert.equal(identity.xHandleLower(), "terafabxai");
  assert.equal(identity.xAccountLabel(), "@terafabXai(과즙루피)");
  assert.equal(identity.xUserId(), "1371642956088627200");
  assert.equal(identity.xProfileUrl("/with_replies"), "https://x.com/terafabXai/with_replies");
}));

test("another account does not inherit the default persona or user id", () => withEnv({ X_HANDLE: "@OtherAcct" }, () => {
  assert.equal(identity.xHandle(), "OtherAcct");
  assert.equal(identity.xAccountLabel(), "@OtherAcct");
  assert.equal(identity.xUserId(), "");
  assert.equal(identity.isOwnStatusUrl("https://x.com/otheracct/status/1"), true);
  assert.equal(identity.isOwnStatusUrl("https://x.com/terafabXai/status/1"), false);
}));

test("persona and user id can be configured explicitly", () => withEnv({ X_HANDLE: "OtherAcct", X_PERSONA_NAME: "새페르소나", X_USER_ID: "42" }, () => {
  assert.equal(identity.xAccountLabel(), "@OtherAcct(새페르소나)");
  assert.equal(identity.xUserId(), "42");
  assert.equal(identity.xStatusUrl("9"), "https://x.com/OtherAcct/status/9");
}));
