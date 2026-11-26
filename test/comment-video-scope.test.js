"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { otherAuthorVideoExcluded } = require("../lib/comment-media-context");

const video = { files: [{ kind: "video" }] };
const image = { files: [{ kind: "image" }] };

test("another author's video post is excluded from Codex review", () => {
  assert.equal(otherAuthorVideoExcluded({ url: "https://x.com/someone/status/1" }, video, "terafabxai"), true);
});
test("images and text on other posts still go through Codex", () => {
  assert.equal(otherAuthorVideoExcluded({ url: "https://x.com/someone/status/1" }, image, "terafabxai"), false);
  assert.equal(otherAuthorVideoExcluded({ url: "https://x.com/someone/status/1" }, { files: [] }, "terafabxai"), false);
});
test("videos on my own post and in reply threads under it are kept", () => {
  assert.equal(otherAuthorVideoExcluded({ url: "https://x.com/terafabXai/status/1" }, video, "terafabxai"), false);
  assert.equal(otherAuthorVideoExcluded({ url: "https://x.com/someone/status/2", rootPostUrl: "https://x.com/terafabXai/status/1" }, video, "terafabxai"), false);
});
