"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const contentLanguage = require("../lib/content-language");
const commentLanguage = require("../lib/comment-language");
const speech = require("../lib/comment-speech");
const hvc = require("../lib/home-verified-comment");

function withLanguage(lang, run) {
  const saved = { lang: process.env.X_CONTENT_LANGUAGE, handle: process.env.X_HANDLE, persona: process.env.X_PERSONA_NAME };
  if (lang) process.env.X_CONTENT_LANGUAGE = lang; else delete process.env.X_CONTENT_LANGUAGE;
  if (lang === "ja") { process.env.X_HANDLE = "xibiovomwv"; process.env.X_PERSONA_NAME = "こはる"; }
  try { run(); } finally {
    for (const [key, env] of [["lang", "X_CONTENT_LANGUAGE"], ["handle", "X_HANDLE"], ["persona", "X_PERSONA_NAME"]]) {
      if (saved[key] === undefined) delete process.env[env]; else process.env[env] = saved[key];
    }
  }
}

const KO_PROMPT = "규칙: 한국어 한 줄, 길이 하한 없이 최대 45자.\nJSON 한 줄만: {\"reply\":\"한국어 댓글\"}";

test("Korean default leaves prompts, rules and reply language untouched", () => withLanguage(null, () => {
  assert.equal(contentLanguage.contentLanguage(), "ko");
  assert.equal(contentLanguage.localizePrompt(KO_PROMPT), KO_PROMPT);
  assert.equal(commentLanguage.replyLanguage(), "ko");
  assert.match(commentLanguage.koreanReplyRules()[0], /댓글 언어는 한국어다/);
  assert.match(speech.commentSpeechRules()[1], /먼저 상대에게 할 말을 정해라/);
  assert.equal(hvc.isHomeVerifiedForeignLanguageDominant("今日のランチは近所のカフェで抹茶パフェを食べました"), true);
}));

test("Japanese mode localizes prompts once and forbids Hangul output", () => withLanguage("ja", () => {
  const out = contentLanguage.localizePrompt(KO_PROMPT);
  assert.match(out, /^\[출력 언어 최우선 규칙/);
  assert.match(out, /@xibiovomwv\(こはる\)/);
  assert.match(out, /일본어 한 줄/);
  assert.match(out, /"reply":"일본어 댓글"/);
  assert.doesNotMatch(out, /규칙: 한국어 한 줄/);
  assert.equal(contentLanguage.localizePrompt(out), out);
  assert.equal(commentLanguage.replyLanguage(), "ja");
  assert.match(commentLanguage.koreanReplyRules()[0], /댓글 언어는 일본어다/);
  assert.match(speech.commentSpeechRules()[0], /日本語モード/);
}));

test("Japanese mode treats only Japanese posts as eligible sources", () => withLanguage("ja", () => {
  assert.equal(commentLanguage.sourceLanguage({ text: "今日のランチは近所のカフェで抹茶パフェを食べました" }), "ja");
  assert.equal(commentLanguage.sourceLanguage({ text: "오늘 점심은 동네 카페에서 말차 파르페 먹었어요" }), "ko");
  assert.equal(hvc.isHomeVerifiedForeignLanguageDominant("오늘 점심은 동네 카페에서 말차 파르페 먹었어요"), true);
  assert.equal(hvc.isHomeVerifiedForeignLanguageDominant("今日のランチは近所のカフェで抹茶パフェを食べました"), false);
  assert.equal(hvc.assessHomeVerifiedOriginalContentSafety("오늘 점심은 동네 카페에서 말차 파르페 먹었어요").reason, "foreign_language_dominant");
  assert.equal(hvc.assessHomeVerifiedOriginalContentSafety("今日のランチは近所のカフェで抹茶パフェを食べました").ok, true);
}));

test("Japanese speech gate rejects Hangul or non-Japanese replies", () => withLanguage("ja", () => {
  const target = { commentSpeechVersion: speech.COMMENT_SPEECH_VERSION };
  assert.deepEqual(speech.commentSpeechIssues("それはずるいw", target), []);
  assert.equal(speech.commentSpeechIssues("귀엽네요", target).length, 1);
  assert.equal(speech.commentSpeechIssues("so cute", target).length, 1);
}));

test("Japanese anchors ground by character bigrams", () => withLanguage("ja", () => {
  const ok = hvc.assessHomeVerifiedSourceAnchorRelaxed("抹茶パフェ食べた", "今日のランチは近所のカフェで抹茶パフェを食べました");
  assert.equal(ok.grounded, true);
  assert.equal(ok.method, "japanese_bigram_overlap");
  const bad = hvc.assessHomeVerifiedSourceAnchorRelaxed("新幹線で旅行", "今日のランチは近所のカフェで抹茶パフェを食べました");
  assert.equal(bad.grounded, false);
}));

test("Japanese mode judges language on the original text, not the Korean media summary", () => withLanguage("ja", () => {
  const original = "今日のランチは近所のカフェで抹茶パフェを食べました";
  const mixed = `${original} 사진에는 말차 파르페와 숟가락이 보이며 카페 테이블 위에 놓여 있다`;
  assert.equal(hvc.assessHomeVerifiedOriginalContentSafety(mixed, { languageText: original }).ok, true);
  assert.equal(hvc.assessHomeVerifiedOriginalContentSafety(mixed).reason, "foreign_language_dominant");
}));

test("Japanese mode writes discovery titles in Japanese and rejects Korean titles", () => withLanguage("ja", () => {
  const titles = require("../lib/discovery-title-refine");
  const prompt = titles.buildDiscoveryTitleRefinePrompt("고양이가 박스에 들어가서 안 나옴ㅋㅋ");
  assert.ok(prompt.startsWith(contentLanguage.JAPANESE_PROMPT_MARK));
  assert.match(prompt, /元投稿/);
  assert.equal(contentLanguage.localizePrompt(prompt), prompt);
  assert.equal(titles.validateRefinedDiscoveryTitle("箱に入った猫が出てこないw", "고양이가 박스에 들어가서 안 나옴ㅋㅋ").ok, true);
  assert.equal(titles.validateRefinedDiscoveryTitle("박스에서 안 나오는 고양이", "고양이가 박스에 들어가서 안 나옴ㅋㅋ").reason, "japanese_title_required");
}));

test("Korean mode keeps the original Korean title prompt", () => withLanguage(null, () => {
  const titles = require("../lib/discovery-title-refine");
  assert.match(titles.buildDiscoveryTitleRefinePrompt("cat in a box"), /^너는 X에 올리는 짧은 한국어 글/);
}));
