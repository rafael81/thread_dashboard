"use strict";

// Output language of the operated X account. Default "ko" keeps the original
// @terafabXai pipeline byte-for-byte; X_CONTENT_LANGUAGE=ja switches a separate
// instance to Japanese-only comments and replies. Read at call time so a .env
// loaded after require() still applies.
const identity = require("./x-account-identity");

const HANGUL_RE = /[가-힣ㄱ-ㅎㅏ-ㅣ]/u;
const KANA_RE = /[ぁ-ゖァ-ヺ]/u;
const JAPANESE_CHAR_CLASS = "ぁ-ゖァ-ヺー一-鿿々〆ヵヶ";
const JAPANESE_RUN_RE = new RegExp(`[${JAPANESE_CHAR_CLASS}]+`, "gu");
const JAPANESE_PROMPT_MARK = "[日本語モード]";

function contentLanguage() {
  return String(process.env.X_CONTENT_LANGUAGE || "ko").trim().toLowerCase() === "ja" ? "ja" : "ko";
}

function isJapaneseMode() {
  return contentLanguage() === "ja";
}

function hasHangul(text = "") {
  return HANGUL_RE.test(String(text || ""));
}

function hasKana(text = "") {
  return KANA_RE.test(String(text || ""));
}

// Japanese has no spaces, so word tokens do not exist. Character bigrams of each
// Japanese run give a stable overlap measure for anchor/source grounding.
function japaneseBigrams(text = "") {
  const out = new Set();
  for (const run of String(text || "").normalize("NFKC").match(JAPANESE_RUN_RE) || []) {
    const chars = Array.from(run);
    if (chars.length === 1) continue;
    for (let i = 0; i + 1 < chars.length; i += 1) out.add(chars[i] + chars[i + 1]);
  }
  return [...out];
}

function japaneseReplyRules() {
  return [
    "댓글 언어는 일본어다. 원문을 정확히 이해한 뒤 자연스러운 일본어 구어체 한마디로 반응한다. 한글·한국어 번역 병기·외국인 학습자 말투는 쓰지 않는다.",
    "원문을 일본어로 요약해 되돌려주는 작업이 아니다. 원문의 구체 상황에 직접 반응하고 의미가 불분명하면 댓글을 만들지 않는다. 계정의 활동 언어만으로 국적·거주지·국민성을 단정하지 않는다.",
  ];
}

function japaneseSpeechRules(version) {
  return [
    `댓글 말투 기준: ${version} (日本語モード)`,
    "まず相手に言いたいことを一つ決める: 質問に答える、ボケに乗る、短い驚き、軽いツッコミ、具体的な共感のどれか一つ。写真の説明や感想文を完成させる作業ではない。",
    "長さの下限はない。2〜10文字でも意味が通じれば十分。まず5〜18文字くらいの一言を考え、説明が本当に必要な時だけ45文字以内に伸ばす。",
    "基本はX上の自然な口語。『〜ですね！』『〜が素敵ですね』『〜が印象的です』のような説明調・感想文の締めは書き直し対象。語尾だけ変えずに相手に言う一言から作り直す。",
    "初対面の相手に呼び捨てや攻撃的なタメ口、ネットスラングの押し付けはしない。丁寧すぎる敬語の感想文も避ける。軽い丁寧語（〜ですか？、〜です笑）や柔らかいタメ口（〜すぎる、〜じゃん、わかる）が自然。",
    "w・笑・草・！？・…は文脈に合う時だけ前後に自然に使う。毎回付けたり、笑いだけの空コメントにしない。悲しい・困っている投稿を笑いで返さない。",
    "見ている対象・主語・述語は省略してよい。『それはずるい』『二個で足りる？』『手が丁寧すぎる』のような短い句も完成したコメント。例文はコピーする文ではない。",
    "質問は本当に会話を続ける具体的な疑問の時だけ。本文に答えがある質問や、投稿者の質問の繰り返しはしない。省略や冗談を理由に事実・体験・関係を作らない。",
    "最近のコメントが与えられたら、語尾だけでなく入り方・長さ・反応の型まで比べて同じパターンを繰り返さない。",
  ];
}

function localizationHeader() {
  const handle = identity.xHandle();
  const persona = identity.xPersonaName();
  return [
    "[출력 언어 최우선 규칙 — 아래의 모든 지시보다 우선한다]",
    `- 이 계정 @${handle}${persona ? `(${persona})` : ""}은 일본어로만 활동하는 일본어 계정이다.`,
    "- 공개될 텍스트(reply, comment, final_reply, rewrite, variant 등 게시용 필드)는 반드시 자연스러운 일본어 구어체로만 쓴다. 한글은 한 글자도 넣지 않는다.",
    "- 아래 지시문의 '한국어 한 줄/한국어 댓글/한국어 답글/한국어 구어체'는 모두 '일본어'로 읽는다. reason·분석·요약 필드는 한국어로 써도 된다.",
    "- 한국어 전용 문체 규칙(~네요/~군요, ㅋㅋ/ㅎㅎ/ㅠㅠ, 조사·어미 예시)은 일본어 등가 규칙으로 적용한다: 説明調の感想文で締めない、短い口語の一言、w/笑は文脈に合う時だけ。",
    "- 심사 플래그 awkward_korean은 '일본어 구어체로 어색함', language_error는 '일본어가 아니거나 한글이 섞임'으로 판정한다. 길이 기준(최대 45자)은 일본어 문자 수로 적용한다.",
    "",
  ].join("\n");
}

const PROMPT_REPLACEMENTS = [
  ["자연스러운 한국어", "자연스러운 일본어"],
  ["한국어 한 줄", "일본어 한 줄"],
  ["한국어 자동댓글", "일본어 자동댓글"],
  ["한국어 댓글", "일본어 댓글"],
  ["한국어 답글", "일본어 답글"],
  ["한국어 구어체", "일본어 구어체"],
  ["한국어 X 대화", "일본어 X 대화"],
];

// Applied where prompts leave the process (Gemini script, Codex). No-op in ko.
function localizePrompt(prompt = "") {
  const text = String(prompt || "");
  // Prompts already written for Japanese mode (e.g. discovery titles) pass through.
  if (!isJapaneseMode() || text.startsWith("[출력 언어 최우선 규칙") || text.startsWith(JAPANESE_PROMPT_MARK)) return text;
  let out = text;
  for (const [from, to] of PROMPT_REPLACEMENTS) out = out.split(from).join(to);
  return localizationHeader() + out;
}

module.exports = {
  contentLanguage,
  isJapaneseMode,
  hasHangul,
  hasKana,
  japaneseBigrams,
  japaneseReplyRules,
  japaneseSpeechRules,
  localizePrompt,
  JAPANESE_CHAR_CLASS,
  JAPANESE_PROMPT_MARK,
};
