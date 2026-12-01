const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  cleanThreadText,
  cleanThreadTextOverride,
  classifyThreadSocialLine,
  linkedThreadMediaAttributionLabels,
  classifyXScheduleDialogState,
  AUTO_SCHEDULE_INTERVAL_MS,
  AUTO_SCHEDULE_MINUTE_STEP,
  autoScheduleOffsetFromLatest,
  autoScheduleRandomMinutes,
  applyAutoScheduleRandomMinute,
  pickAutoScheduleMinute,
  composerTextMatchesExpected,
  assessTerafabxLanguageQuality,
  assessXScheduledEntry,
  scheduledVerificationAttemptDisposition,
  assessTerafabxDiscoveryStyle,
  isAutoStyleScheduleWithinHorizon,
  assessTerafabxCurrentCommentPolicy,
  dashboardDiscoveryRow,
  deriveTerafabxCommentQualityFeedback,
  DuplicateMirrorError,
  evaluateTerafabxCommentWorkflow,
  shouldTerafabxCommentMonitorRequestPrefill,
  terafabxGrokQuotaMonitorFinding,
  findCompletedMirror,
  isPublishedDiscoveryRow,
  isTerafabxQuietPostingTime,
  terafabxDailyCommentProgress,
  terafabxCommentPrefillCooldownDelay,
  parseTerafabxFinalJudge,
  assessTerafabxSourceAnchorGrounding,
  scoreTerafabxClichePenalty,
  selectRootPostMediaCandidates,
  isThreadsVideoPosterUrl,
  isThreadsBlobMediaUrl,
  isThreadsNetworkVideoUrl,
  normalizeThreadsNetworkVideoUrl,
  collectThreadsNetworkVideoUrls,
  countThreadsBlobVideos,
  threadsEmbeddedPostMedia,
  resolveThreadsExtractedMedia,
  selectThreadSourceText,
  shouldAutoRecoverXScheduledAnomaly,
  findXScheduledEntry,
  terafabxGeminiReviewPrompt,
  terafabxGeminiBatchFinalJudgePrompt,
  TERAFABX_GROK_CONTEXT_MODE,
  terafabxGrokContextBatchPrompt,
  normalizeTerafabxContextResult,
  parseTerafabxGrokContextBatch,
  discoveryAutoScheduleRequestMode,
  discoveryScheduleRetryDecision,
  isThreadsMediaRegression,
  isThreadsInvalidPageText,
  isThreadsUnusableExtraction,
  isThreadsShellChromeText,
  threadsInvalidPageError,
  isDiscoveryFailureLabel,
  xAccountVerificationDisposition,
  normalizeDiscoveryScheduleCancelBatchUrls,
  mirrorWorkTabRoleAllowsUrl,
  threadPostSnapshotForMirror,
  isConfirmedTerafabxGrokContext,
  isDiscoveryAutoScheduleSource,
  ensureComposerText,
  mergeDiscoveryRowsWithMirrorHistory,
  mirrorHistoryDashboardRow,
  shouldMarkDiscoveryScheduleFailed,
  shouldReleaseReservedScheduleSlot,
  shouldRecoverDiscoveryPlaceholder,
  splitInssiderReplyChunks,
  truncateXText,
  verifyComposerText,
  xWeightedLength,
  xScheduledTimeNeedles,
  xScheduledCheckboxMatches,
  xScheduleMonitorBrowserConfig,
  xPageReadyState,
  shouldAbortXPageReadyForRateLimit,
  xScheduleRecoveryAction,
  resolveAgentBrowserBin,
  agentBrowserCommandArgs,
  terafabxGrokStateAgentBrowserNamespace,
  ensureNodeExecutablePath,
  terafabxCommentAuthorDailyUsage,
  terafabxCommentAuthorCapDisposition,
  deferTerafabxPendingCommentForAuthorCap,
  terafabxOwnRootReplyUsage,
  terafabxWeightedReplyDecision,
  nextTerafabxWeightedReplyCount,
  terafabxWeightedReplyRunDisposition,
} = require('../mirror_server.js');

test('app share collection and X publishing use isolated browser tab roles', () => {
  assert.equal(mirrorWorkTabRoleAllowsUrl('threads_collect', 'https://www.threads.com/@cat/post/abc'), true);
  assert.equal(mirrorWorkTabRoleAllowsUrl('threads_collect', 'https://x.com/compose/post'), false);
  assert.equal(mirrorWorkTabRoleAllowsUrl('x_publish', 'https://x.com/compose/post'), true);
  assert.equal(mirrorWorkTabRoleAllowsUrl('x_publish', 'https://www.threads.com/@cat/post/abc'), false);

  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  const extractBlock = source.slice(
    source.indexOf('async function extractThreadPost'),
    source.indexOf('async function discoverThreadsTimeline'),
  );
  const publishBlock = source.slice(
    source.indexOf('async function postToX'),
    source.indexOf('async function saveComposeAsXDraft'),
  );
  assert.match(extractBlock, /workRole:\s*MIRROR_WORK_TAB_ROLES\.THREADS_COLLECT/);
  assert.match(publishBlock, /workRole:\s*MIRROR_WORK_TAB_ROLES\.X_PUBLISH/);
  assert.match(source, /threadPostSnapshot:\s*detail\.threadPostSnapshot/);
  assert.match(source, /thread_collection_snapshot_reused/);
});

test('an app share reuses the collected Threads snapshot without a second collection tab', () => {
  const canonicalUrl = 'https://www.threads.com/@cat/post/abc';
  const snapshot = threadPostSnapshotForMirror(canonicalUrl, {
    url: canonicalUrl,
    text: '고양이 원문',
    mediaUrls: ['https://cdn.example/video.mp4'],
    imageMediaUrls: [],
    videoMediaUrls: ['https://cdn.example/video.mp4'],
    likeCount: 12,
    diagnostics: { source: 'threads_dom' },
  });
  assert.equal(snapshot.url, canonicalUrl);
  assert.equal(snapshot.text, '고양이 원문');
  assert.deepEqual(snapshot.mediaUrls, ['https://cdn.example/video.mp4']);
  assert.equal(snapshot.diagnostics.reusedFromCollectionTab, true);
  assert.equal(threadPostSnapshotForMirror('https://www.threads.com/@dog/post/xyz', {
    ...snapshot,
    url: canonicalUrl,
  }), null);
});

test('verified X account DOM wins over an incidental account-settings 429', () => {
  const verified = {
    accountText: 'terafabXai\n@terafabXai',
    profileHref: 'https://x.com/terafabXai',
  };
  assert.equal(
    xAccountVerificationDisposition(verified, 'https://api.x.com/1.1/account/settings.json', 'terafabXai'),
    'verified',
  );
  assert.equal(
    xAccountVerificationDisposition({ accountText: '', profileHref: '' }, 'https://api.x.com/1.1/account/settings.json', 'terafabXai'),
    'rate_limited',
  );
});

test('a previously confirmed Threads media post cannot regress to text-only posting', () => {
  assert.equal(isThreadsMediaRegression(2, 0), true);
  assert.equal(isThreadsMediaRegression(1, 0), true);
  assert.equal(isThreadsMediaRegression(2, 1), false);
  assert.equal(isThreadsMediaRegression(0, 0), false);
  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  assert.match(source, /media_count = MAX\(media_count, \?\)/);
  assert.doesNotMatch(
    source.slice(source.indexOf('async function refetchDiscoveryRow'), source.indexOf('async function reinspectScheduledDiscoverySource')),
    /media_count = 0/
  );
});

test('a Threads not-found page is never accepted as post text', () => {
  assert.equal(isThreadsInvalidPageText(
    '방황하는 모든 자가 길을 잃은 것은 아니지만, 이 페이지는 길을 잃었습니다\n링크가 작동하지 않거나 페이지가 존재하지 않습니다.'
  ), true);
  assert.equal(isThreadsInvalidPageText('아니 저 조그만 머릿속에 지금 물음표 100개 떠 있는 거 아니냐고ㅠㅠ🐱❓'), false);
});

test('Threads app nav chrome is never accepted as post text', () => {
  const chrome = '추천\n새로운 스레드\n검색';
  assert.equal(isThreadsShellChromeText(chrome), true);
  assert.equal(isThreadsInvalidPageText(chrome), true);
  assert.equal(isDiscoveryFailureLabel(chrome), true);
  assert.equal(cleanThreadText(chrome, 'sean970106'), '');
  assert.equal(cleanThreadTextOverride(chrome), '');
  assert.equal(cleanThreadText('sean970106\n추천\n새로운 스레드\n검색\n오늘 날씨 좋다', 'sean970106'), '오늘 날씨 좋다');
  assert.equal(isThreadsShellChromeText('검색해봐'), false);
  assert.equal(isThreadsUnusableExtraction({
    targetArticleFound: false,
    handleFound: false,
  }, [], 'embedded-looking-caption', chrome), true);
  assert.equal(isThreadsUnusableExtraction({
    targetArticleFound: false,
    handleFound: false,
  }, ['https://cdn.example/1.jpg'], 'caption', chrome), false);
});

test('a Threads temporary error page is never accepted as post text', () => {
  const errorPage = [
    '문제가 발생했습니다. 나중에 다시 시도해보세요.',
    '다시 시도',
    '© 2026',
    'Threads 약관',
    '개인정보처리방침',
    '쿠키 정책',
  ].join('\n');
  assert.equal(isThreadsInvalidPageText(errorPage), true);
  assert.equal(isThreadsInvalidPageText('문제가 발생했습니다. 나중에 다시 시도해보세요.'), false);
  assert.equal(isThreadsInvalidPageText('사귀그네'), false);
  assert.equal(isDiscoveryFailureLabel(errorPage), true);
  assert.equal(isDiscoveryFailureLabel('사귀그네'), false);
  assert.equal(
    threadsInvalidPageError(errorPage),
    'Threads 페이지가 오류 상태라 미디어와 본문을 신뢰할 수 없습니다.',
  );
  assert.equal(
    threadsInvalidPageError('이 페이지는 길을 잃었습니다'),
    'Threads 원문이 삭제·비공개·잘못된 링크 상태라 미디어와 본문을 신뢰할 수 없습니다.',
  );
  assert.equal(isThreadsUnusableExtraction({
    targetArticleFound: false,
    handleFound: false,
  }, [], '', errorPage), true);
  assert.equal(isThreadsUnusableExtraction({
    targetArticleFound: true,
    handleFound: true,
  }, ['https://cdn.example/1.jpg'], '', '사귀그네'), false);
  assert.equal(isThreadsUnusableExtraction({
    targetArticleFound: true,
    handleFound: true,
  }, [], '', '사귀그네'), false);

  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  const extractBlock = source.slice(
    source.indexOf('async function extractThreadPost'),
    source.indexOf('async function discoverThreadsTimeline'),
  );
  assert.match(extractBlock, /isThreadsInvalidPageText\(text\) \|\| isThreadsInvalidPageText\(data\.text\)/);
  assert.match(extractBlock, /isThreadsUnusableExtraction\(/);
  assert.match(source, /isDiscoveryFailureLabel\(incomingText\)/);
});

test('a user-deleted X schedule has a dedicated local reconciliation route', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  assert.match(source, /async function confirmDiscoveryScheduledPostDeletedOnX/);
  assert.match(source, /cancelledReason: "user_deleted_on_x"/);
  assert.match(source, /req\.url === "\/api\/discovery\/confirm-x-deleted"/);
});

test('user-deleted X schedule history does not keep the dashboard row reserved', () => {
  const url = 'https://www.youtube.com/shorts/nmKgLmqkj4Q';
  const now = Date.parse('2026-08-16T05:20:00.000Z');
  const merged = mergeDiscoveryRowsWithMirrorHistory([{
    canonicalUrl: url,
    status: 'review',
    textPreview: '5만 톤 배가 산을 넘어갑니다, 펌프 하나 없는 물의 계단',
    scheduledPostAt: null,
  }], now, [{
    canonicalUrl: url,
    status: 'scheduled',
    scheduledAt: '2026-08-16T05:45:00.000Z',
    cancelledReason: 'user_deleted_on_x',
    cancelledAt: '2026-08-16T05:20:00.000Z',
    mediaCount: 1,
  }]);
  assert.equal(merged[0].status, 'review');
  assert.equal(merged[0].scheduledPostAt, null);
});
const {
  agentBrowserInvocation: geminiAgentBrowserInvocation,
  geminiAgentBrowserNamespace,
} = require('../scripts/gemini_custom_prompt.js');

test('automation dashboard shows FxTwitter discovery diagnostics and a manual X home scan', () => {
  // 2026-12-01: the 자동댓글 view moved into components/auto-comment-board.jsx.
  const main = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'main.jsx'), 'utf8');
  const board = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'auto-comment-board.jsx'), 'utf8');
  assert.match(board, /FxTwitter 팔로잉/);
  assert.match(board, /최근 24시간/);
  assert.match(board, /followingCount/);
  assert.match(board, /failedCount/);
  assert.match(board, /targetBacklogCount/);
  assert.match(board, /X 홈 1회 스캔/);
  assert.match(board, /commentDiscovery=\{terafabx\?\.commentDiscovery\}/);
  assert.match(main, /onManualXHomeScan=\{\(\) => runTerafabx\("x-home-scan", "run"\)\}/);
});

test('discovery list exposes auto schedule beside the overflow menu instead of inside it', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');

  assert.match(source, /aria-label="자동 예약"[\s\S]*props\.onAutoSchedule\(row\.original\)/);
  assert.doesNotMatch(source, /<DropdownMenuItem[^>]*onClick=\{\(\) => props\.onAutoSchedule\(row\.original\)\}/);
  assert.match(source, /autoSchedulePending \? "접수 중" : "자동 예약"/);
});

test('discovery status views stay as three direct buttons at every responsive width', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');

  assert.match(source, /<TabsList className="grid h-auto w-full grid-cols-3/);
  assert.match(source, /views\.map\(\(item\) => \([\s\S]*<TabsTrigger key=\{item\.id\} value=\{item\.id\}/);
  assert.doesNotMatch(source, /id="view-selector"/);
});

test('discovery list supports checkbox selection and ordered batch auto-schedule queueing', () => {
  const tableSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');
  const dashboardSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'main.jsx'), 'utf8');

  assert.match(tableSource, /type RowSelectionState/);
  assert.match(tableSource, /aria-label="현재 페이지 전체 선택"/);
  assert.match(tableSource, /선택 \{table\.getSelectedRowModel\(\)\.rows\.length\}개 자동 예약/);
  assert.match(tableSource, /await props\.onBatchAutoSchedule\(selectedRows\)/);
  assert.match(dashboardSource, /async function queueDiscoveryAutoScheduleBatch\(selectedRows\)/);
  assert.match(dashboardSource, /for \(const row of rowsToQueue\)/);
  assert.match(dashboardSource, /"dashboard_batch_auto_schedule"/);
  assert.match(dashboardSource, /onBatchAutoSchedule=\{queueDiscoveryAutoScheduleBatch\}/);
});

test('discovery list shows a direct discard button on discovered and posted rows', () => {
  const tableSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');
  assert.match(tableSource, /isScheduled \? \([\s\S]*onCancelSchedule[\s\S]*\) : \([\s\S]*onDiscard[\s\S]*삭제/);
  assert.match(tableSource, /variant="destructive"[\s\S]*Trash2Icon[\s\S]*삭제/);
});

test('discovery list supports selected batch discard for discovered rows', () => {
  const tableSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');
  const dashboardSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'main.jsx'), 'utf8');

  assert.match(tableSource, /선택 \{table\.getSelectedRowModel\(\)\.rows\.length\}개 삭제/);
  assert.match(tableSource, /await props\.onBatchDiscard\(selectedRows\)/);
  assert.match(dashboardSource, /async function discardDiscoveryRowsBatch\(selectedRows\)/);
  assert.match(dashboardSource, /\/api\/discovery\/discard/);
  assert.match(dashboardSource, /onBatchDiscard=\{discardDiscoveryRowsBatch\}/);
});

test('scheduled list supports checkbox selection and batch X schedule cancel', () => {
  const tableSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'components', 'data-table.tsx'), 'utf8');
  const dashboardSource = fs.readFileSync(path.join(__dirname, '..', 'dashboard', 'src', 'main.jsx'), 'utf8');
  const serverSource = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');

  assert.match(tableSource, /view === "discovered" \|\| view === "scheduled"/);
  assert.match(tableSource, /view === "scheduled"\s*&& row\.original\.status === "scheduled"/);
  assert.match(tableSource, /선택 \{table\.getSelectedRowModel\(\)\.rows\.length\}개 예약 취소/);
  assert.match(tableSource, /await props\.onBatchCancelSchedule\(selectedRows\)/);
  assert.match(dashboardSource, /async function cancelDiscoveryScheduledRowsBatch\(selectedRows\)/);
  assert.match(dashboardSource, /\/api\/discovery\/cancel-schedule-batch/);
  assert.match(dashboardSource, /onBatchCancelSchedule=\{cancelDiscoveryScheduledRowsBatch\}/);
  assert.match(serverSource, /req\.url === "\/api\/discovery\/cancel-schedule-batch"/);
  assert.match(serverSource, /async function cancelDiscoveryScheduledPostsBatch/);
  assert.match(serverSource, /dashboard_schedule_cancel_batch/);
});

test('batch schedule cancel URLs are normalized and deduped', () => {
  assert.deepEqual(normalizeDiscoveryScheduleCancelBatchUrls([
    " https://www.threads.com/@a/post/AAA?x=1 ",
    "https://www.threads.com/@a/post/AAA",
    "https://www.threads.com/@b/post/BBB",
    "",
    "https://www.threads.com/@a/post/AAA/",
  ]), [
    "https://www.threads.com/@a/post/AAA",
    "https://www.threads.com/@b/post/BBB",
  ]);
  assert.deepEqual(
    normalizeDiscoveryScheduleCancelBatchUrls("https://www.threads.com/@c/post/CCC"),
    ["https://www.threads.com/@c/post/CCC"],
  );
});

test('ordinary auto comments count posted and pending reservations per author on the KST date', () => {
  const state = {
    commentHistory: [{ targetUrl: 'https://x.com/Foo/status/1', postedAt: '2026-07-20T00:00:00.000Z', replyUrl: 'https://x.com/terafabXai/status/11', source: 'prefill' }],
    pendingCommentPosts: [{ targetUrl: 'https://x.com/foo/status/2', status: 'pending', queuedAt: '2026-07-20T01:00:00.000Z', source: 'prefill' }],
  };
  const usage = terafabxCommentAuthorDailyUsage(state, { targetUrl: 'https://x.com/FOO/status/3', source: 'prefill' }, new Date('2026-07-20T06:00:00.000Z'));
  assert.deepEqual({ handle: usage.handle, posted: usage.posted, reserved: usage.reserved, used: usage.used, allowed: usage.allowed }, { handle: 'foo', posted: 1, reserved: 1, used: 2, allowed: false });
});

test('ordinary auto comment author cap resets at the KST date boundary', () => {
  const state = { commentHistory: [{ targetUrl: 'https://x.com/foo/status/1', postedAt: '2026-07-19T14:59:59.000Z', replyUrl: 'https://x.com/terafabXai/status/11', source: 'prefill' }], pendingCommentPosts: [] };
  assert.equal(terafabxCommentAuthorDailyUsage(state, { targetUrl: 'https://x.com/foo/status/2', source: 'prefill' }, new Date('2026-07-19T15:00:01.000Z')).allowed, true);
});

test('a third ordinary comment for one author is excluded before enqueue', () => {
  const state = { commentHistory: [
    { targetUrl: 'https://x.com/foo/status/1', postedAt: '2026-07-20T01:00:00.000Z', replyUrl: 'https://x.com/terafabXai/status/11', source: 'prefill' },
    { targetUrl: 'https://x.com/foo/status/2', postedAt: '2026-07-20T02:00:00.000Z', replyUrl: 'https://x.com/terafabXai/status/12', source: 'prefill' },
  ], pendingCommentPosts: [] };
  assert.equal(terafabxCommentAuthorCapDisposition(state, { targetUrl: 'https://x.com/foo/status/3', source: 'prefill' }, new Date('2026-07-20T06:00:00.000Z')).reason, 'author_daily_cap_reached');
});

test('cap deferral preserves a quality-approved pending comment without increasing attempts', () => {
  const deferred = deferTerafabxPendingCommentForAuthorCap({ targetUrl: 'https://x.com/foo/status/3', status: 'pending', attempts: 1 }, '2026-07-20T15:00:00.000Z');
  assert.equal(deferred.attempts, 1);
  assert.equal(deferred.status, 'pending');
  assert.equal(deferred.lastFailureReason, 'author_daily_cap_reached');
  assert.equal(deferred.nextAttemptAt, '2026-07-20T15:00:00.000Z');
});

test('automatic own-post replies stop at two total replies per root post across dates', () => {
  const rootPostUrl = 'https://x.com/terafabXai/status/100';
  const state = { ownPostReplyHistory: [
    { rootPostUrl, targetUrl: 'https://x.com/a/status/1', replyUrl: 'https://x.com/terafabXai/status/11', postedAt: '2026-07-19T01:00:00.000Z' },
    { rootPostUrl, targetUrl: 'https://x.com/b/status/2', replyUrl: 'https://x.com/terafabXai/status/12', postedAt: '2026-07-20T01:00:00.000Z' },
  ], ownPostReplyManualQueue: [] };
  assert.deepEqual(terafabxOwnRootReplyUsage(state, rootPostUrl), { rootPostUrl, posted: 2, reserved: 0, used: 2, limit: 2, allowed: false });
});

test('one own-post reply becomes due after five successful ordinary comments', () => {
  assert.equal(terafabxWeightedReplyDecision({ successfulAutoCommentsSinceOwnReply: 4 }).due, false);
  assert.equal(terafabxWeightedReplyDecision({ successfulAutoCommentsSinceOwnReply: 5 }).due, true);
  assert.equal(nextTerafabxWeightedReplyCount(7, 'own_post_reply', true), 0);
  assert.equal(nextTerafabxWeightedReplyCount(4, 'ordinary_comment', true), 5);
  assert.equal(nextTerafabxWeightedReplyCount(5, 'own_post_reply', false), 5);
});

test('weighted own-post reply is not starved while comment prefill is running', () => {
  const disposition = terafabxWeightedReplyRunDisposition({
    successfulAutoCommentsSinceOwnReply: 5,
    lastWeightedOwnReplyAttemptAt: null,
  }, {
    now: new Date('2026-07-20T07:00:00.000Z'),
    quiet: false,
    ownReplyBusy: false,
    commentPrefillBusy: true,
  });

  assert.equal(disposition.due, true);
  assert.equal(disposition.allowed, true);
});

test('TerafabX discovery style accepts a short Korean visual entertainment hook', () => {
  const result = assessTerafabxDiscoveryStyle(
    { likeCount: 5200, textPreview: '차에 치인 척하는 사람은 봤는데 고양이는 처음 봄ㅋㅋ' },
    {
      text: '차에 치인 척하는 사람은 봤는데 고양이는 처음 봄ㅋㅋ',
      likeCount: 5200,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(result.pass, true);
  assert.ok(result.score >= 6);
  assert.equal(result.signals.entertainment, true);
});

test('TerafabX discovery style fails closed for personal diary captions', () => {
  const text = '운동이 인생 0순위인데 강인수 대표님 발 힘무게 1톤은 좀...';
  const result = assessTerafabxDiscoveryStyle(
    { likeCount: 8000, textPreview: text },
    {
      text,
      likeCount: 8000,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(result.pass, false);
  assert.equal(result.personalCommentary, true);
  assert.ok(result.reasons.includes('personal_commentary'));
});

test('TerafabX discovery style requires cute animal captions and engagement over 1000', () => {
  const animal = assessTerafabxDiscoveryStyle(
    { likeCount: 2500, textPreview: '고양이는 처음 봄ㅋㅋ' },
    {
      text: '고양이는 처음 봄ㅋㅋ',
      likeCount: 2500,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(animal.pass, true);
  assert.equal(animal.animalCute, true);
  assert.equal(animal.engagementOk, true);

  const nonAnimal = assessTerafabxDiscoveryStyle(
    { likeCount: 9000, textPreview: '리필통 안 씻고 팩 통째로 넣는 거 발견함ㅋㅋ' },
    {
      text: '리필통 안 씻고 팩 통째로 넣는 거 발견함ㅋㅋ',
      likeCount: 9000,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(nonAnimal.pass, false);
  assert.equal(nonAnimal.animalCute, false);

  const low = assessTerafabxDiscoveryStyle(
    { likeCount: 500, viewCount: 800, textPreview: '강아지 꼬순내 미침ㅋㅋ' },
    {
      text: '강아지 꼬순내 미침ㅋㅋ',
      likeCount: 500,
      viewCount: 800,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(low.pass, false);
  assert.equal(low.engagementOk, false);

  const timelineKept = assessTerafabxDiscoveryStyle(
    { likeCount: 1800, textPreview: '강아지 꼬순내 미침ㅋㅋ' },
    {
      text: '강아지 꼬순내 미침ㅋㅋ',
      likeCount: 1,
      viewCount: 0,
      mediaUrls: ['https://cdn.example/video.mp4'],
      diagnostics: { mediaCandidates: [{ width: 720, height: 1280 }] },
    },
  );
  assert.equal(timelineKept.engagementOk, true);
  assert.equal(timelineKept.engagement, 1800);
});

test('TerafabX discovery style fails closed for political or promotional posts', () => {
  for (const text of [
    '대통령 정당 지지율 속보를 정리했습니다',
    '공동구매 할인코드는 DM 주세요',
  ]) {
    const result = assessTerafabxDiscoveryStyle(
      { likeCount: 10000, textPreview: text },
      {
        text,
        likeCount: 10000,
        mediaUrls: ['https://cdn.example/image.jpg'],
        diagnostics: { mediaCandidates: [{ width: 1080, height: 1080 }] },
      },
    );
    assert.equal(result.pass, false);
    assert.equal(result.excluded, true);
  }
});

test('TerafabX discovery style rejects missing media and long informational captions', () => {
  const noMedia = assessTerafabxDiscoveryStyle(
    { likeCount: 9000, textPreview: '이게 어떻게 된 거지?' },
    { text: '이게 어떻게 된 거지?', likeCount: 9000, mediaUrls: [], diagnostics: {} },
  );
  assert.equal(noMedia.pass, false);

  const longInfo = '방법과 꿀팁을 정리했습니다. '.repeat(12);
  const result = assessTerafabxDiscoveryStyle(
    { likeCount: 9000, textPreview: longInfo },
    {
      text: longInfo,
      likeCount: 9000,
      mediaUrls: ['https://cdn.example/image.jpg'],
      diagnostics: { mediaCandidates: [{ width: 1080, height: 1080 }] },
    },
  );
  assert.equal(result.pass, false);
  assert.equal(result.longInfoPost, true);
});

test('TerafabX automatic discovery scheduling does not fill slots beyond its runway', () => {
  const now = Date.parse('2026-07-19T06:00:00.000Z');
  assert.equal(isAutoStyleScheduleWithinHorizon('2026-07-20T00:00:00.000Z', now, 18), true);
  assert.equal(isAutoStyleScheduleWithinHorizon('2026-07-20T00:01:00.000Z', now, 18), false);
  assert.equal(isAutoStyleScheduleWithinHorizon('2026-07-19T05:59:00.000Z', now, 18), false);
});
const { DEFAULT_GROK_URL, agentBrowserInvocation, agentBrowserProfileDir, buildGrokBatchCommandChunks, buildGrokBatchCommands, buildGrokHistoryRecoveryEvalScript, isGrokPromptEcho, isGrokTitleResponse, namespaceProcessIds, normalizeGrokTitleResponse, ownedGrokBrowserPidsFromPs, parseDoneMarker } = require('../scripts/terafabx-grok-web-agent.js');

test('sharp runtime dependency is importable', async () => {
  const sharp = await import('sharp');
  assert.equal(typeof sharp.default, 'function');
});

test('TerafabX Grok context batch keeps target indexes isolated', () => {
  const targets = [
    { url: 'https://x.com/a/status/1', targetText: '의정부고 졸업사진에서 손흥민 닮은 학생' },
    { url: 'https://x.com/b/status/2', targetText: '댓글 백 개도 어렵다는 이야기' },
  ];
  const prompt = terafabxGrokContextBatchPrompt(targets, '', 'Grok', 'gctx-12345678-1234-1234-1234-123456789abc');
  assert.match(prompt, /### index=0/);
  assert.match(prompt, /### index=1/);
  assert.match(prompt, /서로 내용을 섞지 마라/);
  assert.match(prompt, /gctx-12345678-1234-1234-1234-123456789abc/);

  const parsed = parseTerafabxGrokContextBatch(JSON.stringify([
    { index: 1, context_summary: '댓글을 백 개 작성하기도 어렵다며 다른 이용자들의 작성 방식을 궁금해하는 가벼운 하소연이다.', key_points: ['백 개 작성', '가벼운 하소연'], reply: '백 개는 생각만 해도 손가락이 아프겠네요' },
    { index: 0, context_summary: '의정부고 졸업사진 속 손흥민 닮은 학생을 보고 놀라는 유머 글이다.', key_points: ['의정부고 졸업사진', '손흥민 닮은 학생'], reply: '졸업사진에서 손흥민 분위기가 바로 보이네요' },
  ]), targets);

  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].ok, true);
  assert.match(parsed[0].context.contextSummary, /손흥민/);
  assert.match(parsed[0].context.reply, /졸업사진/);
  assert.equal(parsed[1].ok, true);
  assert.match(parsed[1].context.contextSummary, /백 개/);
});

test('TerafabX Grok context batch fails closed for a missing index', () => {
  const targets = [
    { url: 'https://x.com/a/status/1', targetText: '첫 글' },
    { url: 'https://x.com/b/status/2', targetText: '둘째 글' },
  ];
  const parsed = parseTerafabxGrokContextBatch(JSON.stringify([
    { index: 0, context_summary: '첫 번째 글의 주제와 감정 및 안전하게 반응할 지점을 충분히 자세히 분석한 결과다.', key_points: ['첫 글'], reply: '첫 번째 글의 구체적인 장면이 눈에 들어오네요' },
  ]), targets);
  assert.equal(parsed[0].ok, true);
  assert.equal(parsed[1].ok, false);
});

test('TerafabX accepts a confirmed Grok batch provider record', () => {
  assert.equal(isConfirmedTerafabxGrokContext({
    summary: 'Grok이 원문 주제와 장면 및 감정을 충분히 분석하고 안전한 반응 지점을 확인했다.',
    keyPoints: ['원문의 구체적인 장면', '안전한 반응 지점'],
    rawPreview: '{"context_summary":"verified","reply":"draft"}',
    provider: 'web-context-batch',
  }), true);
});

test('TerafabX Grok context survives persisted summary field on retry', () => {
  const context = normalizeTerafabxContextResult({
    summary: '재시도 전에 저장된 원문 문맥 요약을 그대로 복원해야 한다.',
    keyPoints: ['원문 문맥', '재시도'],
  });
  assert.match(context.contextSummary, /원문 문맥 요약/);
  assert.deepEqual(context.keyPoints, ['원문 문맥', '재시도']);
});

test('past scheduled discovery row is treated as posted on dashboard', () => {
  const now = Date.parse('2026-07-05T08:00:00.000Z');
  const row = {
    canonicalUrl: 'https://inssider.kr/posts/003001/73202',
    status: 'scheduled',
    scheduledPostAt: '2026-07-05T07:40:00.000Z',
    postedAt: '2026-07-05 07:17:34',
  };
  assert.equal(isPublishedDiscoveryRow(row, now), true);
  assert.deepEqual(dashboardDiscoveryRow(row, now), {
    ...row,
    status: 'posted',
    postedAt: '2026-07-05T07:40:00.000Z',
    scheduledPostAt: null,
    scheduleDelivery: 'x_native',
  });
});

test('future scheduled discovery row remains scheduled', () => {
  const now = Date.parse('2026-07-05T07:00:00.000Z');
  const row = {
    canonicalUrl: 'https://inssider.kr/posts/003001/73202',
    status: 'scheduled',
    scheduledPostAt: '2026-07-05T07:40:00.000Z',
    postedAt: '2026-07-05 07:17:34',
  };
  assert.equal(isPublishedDiscoveryRow(row, now), false);
  assert.equal(dashboardDiscoveryRow(row, now).status, 'scheduled');
});

test('mirror-history can backfill a missing posted dashboard row', () => {
  const now = Date.parse('2026-07-05T08:00:00.000Z');
  const entry = {
    canonicalUrl: 'https://inssider.kr/posts/003001/73202',
    status: 'scheduled',
    scheduledAt: '2026-07-05T07:40:00.000Z',
    mediaCount: 1,
    completedAt: '2026-07-05T07:17:34.351Z',
  };
  const row = mirrorHistoryDashboardRow(entry, now);
  assert.equal(row.status, 'posted');
  assert.equal(row.postedAt, '2026-07-05T07:40:00.000Z');
});

test('mergeDiscoveryRowsWithMirrorHistory promotes existing scheduled row after publish time', () => {
  const now = Date.parse('2026-07-05T08:00:00.000Z');
  const rows = [{
    canonicalUrl: 'https://inssider.kr/posts/003001/73202',
    status: 'scheduled',
    scheduledPostAt: '2026-07-05T07:40:00.000Z',
    postedAt: '2026-07-05 07:17:34',
    mediaCount: 0,
  }];
  const historyEntries = [{
    canonicalUrl: 'https://inssider.kr/posts/003001/73202',
    status: 'scheduled',
    scheduledAt: '2026-07-05T07:40:00.000Z',
    mediaCount: 1,
    completedAt: '2026-07-05T07:17:34.351Z',
  }];
  const merged = mergeDiscoveryRowsWithMirrorHistory(rows, now, historyEntries);
  assert.equal(merged[0].status, 'posted');
  assert.equal(merged[0].scheduledPostAt, null);
  assert.equal(merged[0].mediaCount, 1);
});

test('inssider reply chunks stay below X weighted length budget', () => {
  const text = '거래처별 특징, 실수하기 쉬운 부분, 업무 순서, 엑셀 함수, 자주 쓰는 메일 문구까지 5년 동안 틈틈이 정리했습니다. 회사에서 시킨 적은 없고, 전부 제가 편하려고 만든 자료였습니다. 그런데 퇴사 소식을 들은 팀장님이 갑자기 말씀하시더라고요.';
  const chunks = splitInssiderReplyChunks(text, 180);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => xWeightedLength(chunk) <= 180));
});

test('TerafabX quiet posting window blocks 01:00-07:00 KST only', () => {
  assert.equal(isTerafabxQuietPostingTime(new Date('2026-07-04T15:59:00.000Z')), false); // 00:59 KST
  assert.equal(isTerafabxQuietPostingTime(new Date('2026-07-04T16:00:00.000Z')), true); // 01:00 KST
  assert.equal(isTerafabxQuietPostingTime(new Date('2026-07-04T21:59:00.000Z')), true); // 06:59 KST
  assert.equal(isTerafabxQuietPostingTime(new Date('2026-07-04T22:00:00.000Z')), false); // 07:00 KST
});

test('TerafabX prefill cooldown schedules the exact remaining delay', () => {
  const startedAt = Date.parse('2026-07-13T16:43:50.000Z');
  assert.equal(terafabxCommentPrefillCooldownDelay(startedAt, startedAt + 3_000), 2_000);
  assert.equal(terafabxCommentPrefillCooldownDelay(startedAt, startedAt + 5_000), 0);
});

test('TerafabX final judge lets structured Gemini cliche flags override a perfect score', () => {
  const reply = '주말 출근하시는 분들을 향한 따뜻한 응원에 마음이 훈훈해지네요 작성자님도 재충전의 시간 보내세요';
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 40,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: true, context_error: false,
    reason: '모델 평가는 만점',
  }), reply);

  assert.equal(scoreTerafabxClichePenalty(reply).penalty, 42);
  assert.equal(result.rawScore, 100);
  assert.equal(result.score, 100);
  assert.equal(result.passed, false);
  assert.deepEqual(result.flaggedQualityIssues, ['cliche']);

  const repeatedOwnPostReply = '진짜 신기하게 딱 보이지 않나요ㅋㅋ';
  const repeatedResult = parseTerafabxFinalJudge(JSON.stringify({
    context: 40,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: true, context_error: false,
    reason: '문맥은 맞지만 반복 감탄 템플릿',
  }), repeatedOwnPostReply);
  assert.equal(scoreTerafabxClichePenalty(repeatedOwnPostReply).penalty, 16);
  assert.equal(repeatedResult.rawScore, 100);
  assert.equal(repeatedResult.score, 100);
  assert.equal(repeatedResult.passed, false);
});

test('TerafabX language gate rejects redundant expression and face nouns', () => {
  assert.deepEqual(
    assessTerafabxLanguageQuality('사슴 표정이 정말 황당하다는 얼굴이네요').errors,
    ['redundant_expression_face_nouns'],
  );
  assert.equal(assessTerafabxLanguageQuality('사슴 표정이 진짜 당황한 것 같아요').ok, true);
});

test('TerafabX Gemini rewrite prompt does not ask the rewriting model to score itself', () => {
  const prompt = terafabxGeminiReviewPrompt(
    { url: 'https://x.com/example/status/1', targetText: '주말 출근자들을 응원합니다.' },
    { reply: '주말에도 힘내세요', contextSummary: '주말 출근자 응원', keyPoints: ['응원'] },
  );

  assert.doesNotMatch(prompt, /"score"\s*:/);
  assert.match(prompt, /이 단계에서 점수를 매기지 않는다/);
  assert.match(prompt, /길이 하한 없이 최대 45자/);
  assert.doesNotMatch(prompt, /12~30자|8~45자/);
  assert.match(prompt, /길이를 늘리기보다 원문의 구체적인/);
});

test('TerafabX Gemini quality prompts flag reusable engagement endings', () => {
  const prompt = require('../mirror_server.js').terafabxGeminiBatchFinalJudgePrompt([{
    target: { url: 'https://x.com/example/status/1', targetText: '결항확인서를 꼭 발급하세요' },
    prepared: { comment: '미리 저장해 둡니다', grokContext: { summary: '결항 대처 팁', keyPoints: [] } },
  }]);

  assert.match(prompt, /마음에 와닿네요/);
  assert.match(prompt, /도움이 되면 좋겠네요/);
  assert.match(prompt, /미리 저장해 둡니다/);
});

test('TerafabX Gemini quality prompts forbid invented personal experience', () => {
  const prompt = require('../mirror_server.js').terafabxGeminiBatchFinalJudgePrompt([{
    target: { url: 'https://x.com/example/status/1', targetText: '엽떡 덜매운맛도 이제 맵다' },
    prepared: { comment: '어느 순간부터 확 매워지더라', grokContext: { summary: '매운맛 이야기', keyPoints: [] } },
  }]);

  assert.match(prompt, /직접 경험을 꾸며내면 unsupported_claim=true/);
  assert.match(prompt, /제공된 영상·사진을 보고 한 관찰은 직접 경험 주장과 구분/);
});

test('TerafabX Gemini quality prompts reject unsupported recurring claims and broad anchors', () => {
  const prompt = require('../mirror_server.js').terafabxGeminiBatchFinalJudgePrompt([{
    target: { url: 'https://x.com/example/status/1', targetText: '2026 의정부고 졸업사진, 손흥민은 진짜 본인인 줄' },
    prepared: { comment: '의정부고 졸업사진은 매년 퀄리티가 엄청나네요', grokContext: { summary: '2026년 졸업사진', keyPoints: [] } },
  }]);

  assert.match(prompt, /특정 연도만 말하는데 댓글이 '매년'/);
  assert.match(prompt, /인물·행동·숫자처럼 더 구별되는 핵심/);
});

test('TerafabX manual audit can disable automatic repair after final judge rejection', () => {
  const { shouldRepairTerafabxBatchFailures } = require('../mirror_server.js');

  assert.equal(shouldRepairTerafabxBatchFailures({}), true);
  assert.equal(shouldRepairTerafabxBatchFailures({ repairAttempt: 1 }), false);
  assert.equal(shouldRepairTerafabxBatchFailures({ repairFailed: false }), false);
});

test('TerafabX final judge passes a natural specific reply at the quality threshold', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 36,
    naturalness: 23,
    specificity: 13,
    concision: 9,
    non_ai_style: 9,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: false, context_error: false, unsupported_claim: false,
    cross_post_reusable: false, headline_tone: false, specificity_error: false,
    semantic_role_error: false, direct_response_error: false, logical_leap_error: false,
    source_anchor: '주말 출근자들',
    reason: '원문의 주말 출근 응원에 짧고 자연스럽게 반응함',
  }), '주말 출근자들에게 건넨 커피 응원이 딱 힘이 되겠네요', {
    targetText: '주말 출근자들에게 커피 한 잔과 함께 힘내라는 응원을 보냅니다',
  });

  assert.equal(result.score, 90);
  assert.equal(result.passed, true);
});

test('TerafabX final judge rejects an otherwise clean reply below 90', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 35,
    naturalness: 22,
    specificity: 12,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: false, context_error: false,
    cross_post_reusable: false, headline_tone: false, specificity_error: false,
    source_anchor: '위험한 남자',
    reason: '문맥은 맞지만 구체성과 자연스러움이 부족함',
  }), '분위기를 보니 위험한 매력이라는 뜻인 듯', {
    targetText: '위험한 남자라는 농담과 파티 영상',
  });

  assert.equal(result.score, 89);
  assert.equal(result.passed, false);
});

test('TerafabX final judge blocks a reusable headline-style prefill despite a perfect score', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 40, naturalness: 25, specificity: 15, concision: 10, non_ai_style: 10,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: false, context_error: false,
    cross_post_reusable: true, headline_tone: true, specificity_error: true,
    source_anchor: '결혼 사기 의혹',
    reason: '다른 스캔들 글에도 붙는 기사 제목형 일반론',
  }), '폭로성 스캔들은 사실 확인이 먼저 필요합니다', {
    targetText: '결혼 사기 의혹과 임신 기간 중 교제 논란',
  });

  assert.equal(result.rawScore, 100);
  assert.equal(result.passed, false);
  assert.deepEqual(result.flaggedQualityIssues, ['cross_post_reusable', 'headline_tone', 'specificity_error']);
});

test('TerafabX final judge rejects a high total score when context is below the hard gate', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 29,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false, awkward_korean: false, translation_tone: false, cliche: false, context_error: false,
    reason: '문장은 자연스럽지만 원문 맥락 반영이 부족함',
  }), '짧고 자연스럽지만 다른 글에도 붙일 수 있는 댓글');

  assert.equal(result.rawScore, 89);
  assert.equal(result.contextPassed, false);
  assert.equal(result.passed, false);
});

test('TerafabX final judge accepts a source anchor found in quoted post text', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 40,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false,
    awkward_korean: false,
    translation_tone: false,
    cliche: false,
    context_error: false,
    unsupported_claim: false,
    cross_post_reusable: false,
    headline_tone: false,
    specificity_error: false,
    semantic_role_error: false,
    direct_response_error: false,
    logical_leap_error: false,
    source_anchor: '엉덩이 가운데에 넣어줍니다',
    reason: '인용 원문의 구체적인 행동을 정확히 짚음',
  }), '엉덩이 밑에 손 넣는 것부터 따라 해봐야겠어요', {
    targetText: '물리치료사가 알려주는 수제 동영상',
    quotePostText: '중지 손가락을 엉덩이 가운데에 넣어줍니다',
  });

  assert.equal(result.sourceAnchorGrounded, true);
  assert.equal(result.passed, true);
});

test('TerafabX source grounding accepts Korean particles and confirmed media-context token overlap', () => {
  const groundingContext = {
    contextSummary: '비가 오는 날 강아지에게 비닐봉지로 급히 우비를 만들어 입힌 뒤 산책하는 장면이다.',
    keyPoints: ['비닐봉지를 우비처럼 사용함', '강아지가 빗속에서 산책함'],
    rawPreview: '{"context":"confirmed media observation"}',
    provider: 'web-context',
  };
  const grounding = assessTerafabxSourceAnchorGrounding('비닐봉지 우비', {
    rootPostText: '어떻게 해서든 산책은 나가야 함',
    targetText: '산책은 가야죠',
    groundingContext,
  });
  assert.equal(grounding.grounded, true);
  assert.equal(grounding.method, 'normalized_token_overlap');
  assert.deepEqual(grounding.matchedTokens, ['비닐봉지', '우비']);

  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 40,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false,
    awkward_korean: false,
    translation_tone: false,
    cliche: false,
    context_error: false,
    unsupported_claim: false,
    cross_post_reusable: false,
    headline_tone: false,
    specificity_error: false,
    semantic_role_error: false,
    direct_response_error: false,
    logical_leap_error: false,
    source_anchor: '비닐봉지 우비',
    reason: '원문 미디어의 비닐봉지 우비 장면에 직접 호응함',
  }), '비닐봉지 우비라도 입혀서 나가야죠 뭐', {
    rootPostText: '어떻게 해서든 산책은 나가야 함',
    targetText: '산책은 가야죠',
    groundingContext,
  });
  assert.equal(result.score, 100);
  assert.equal(result.sourceAnchorGrounded, true);
  assert.equal(result.sourceAnchorGrounding.method, 'normalized_token_overlap');
  assert.equal(result.passed, true);
});

test('TerafabX source grounding accepts actual shopping-bag and baby-bear media anchors', () => {
  const shoppingBag = assessTerafabxSourceAnchorGrounding(
    '쇼핑백에 앞부분이 들어간 채 함께 걷는 고양이',
    {
      rootPostText: '하도가출해서 이러고 다닌데 ㅋㅋㅋㅋ',
      targetText: 'ㅋㅋㅋㅋ귀엽네요',
      groundingContext: {
        contextSummary: '주인이 들고 있는 쇼핑백에 앞부분이 들어간 채 함께 걷는 고양이 영상이다.',
        keyPoints: ['쇼핑백에 고양이 앞부분이 들어간 상태로 걷는 장면'],
        rawPreview: '{"context":"confirmed shopping bag video"}',
        provider: 'web-context',
      },
    },
  );
  assert.equal(shoppingBag.grounded, true);

  const babyBear = assessTerafabxSourceAnchorGrounding('두 발로', {
    rootPostText: '이런....😍😅',
    targetText: '너무 사랑스러워요',
    groundingContext: {
      contextSummary: '어미 곰은 네 발로 걷고 아기 곰들이 두 발로 서는 영상이다.',
      keyPoints: ['아기 곰들이 두 발로 서 있음'],
      rawPreview: '{"context":"confirmed bear video"}',
      provider: 'web-context',
    },
  });
  assert.equal(babyBear.grounded, true);
});

test('TerafabX source grounding still rejects unrelated or generic anchors', () => {
  const target = {
    rootPostText: '쇼핑백에 들어가 걷는 고양이',
    targetText: '귀엽네요',
  };
  assert.equal(
    assessTerafabxSourceAnchorGrounding('비닐봉지 우비', target).grounded,
    false,
  );
  assert.equal(
    assessTerafabxSourceAnchorGrounding('영상', target).grounded,
    false,
  );
});

test('TerafabX final judge rejects a concrete association absent from the source', () => {
  const result = parseTerafabxFinalJudge(JSON.stringify({
    context: 40,
    naturalness: 25,
    specificity: 15,
    concision: 10,
    non_ai_style: 10,
    fatal_error: false,
    language_error: false,
    awkward_korean: false,
    translation_tone: false,
    cliche: false,
    context_error: false,
    unsupported_claim: true,
    cross_post_reusable: false,
    headline_tone: false,
    specificity_error: false,
    source_anchor: '민초',
    reason: '원문에 없는 치약 맛을 연상만으로 추가함',
  }), '치약 맛이랑 초코 맛은 완전히 다르죠', {
    targetText: '민초 좋아해?',
    quotePostText: '민트 좋아해?',
  });

  assert.equal(result.rawScore, 100);
  assert.equal(result.passed, false);
  assert.deepEqual(result.flaggedQualityIssues, ['unsupported_claim']);
});

test('TerafabX current policy rejects a currency unit invented from a bare number', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    source: 'prefill',
    queuedAt: '2026-07-13T16:38:51.152Z',
    targetText: '살까',
    quotePostText: '결승전 잔디를 한조각에 60에 판다고',
    comment: '결승전 잔디 한 조각이 육십만 원이라니',
    grokContext: { summary: '잔디 가격에 놀라는 글' },
    geminiReview: {
      score: 100,
      finalJudge: {
        score: 100,
        dimensions: { context: 40 },
        passed: true,
        fatalError: false,
        qualityFlagsComplete: true,
        genericityFlagsComplete: true,
        sourceAnchorGrounded: true,
        flaggedQualityIssues: [],
      },
    },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('unsupported_currency_unit_expansion'));
});

test('TerafabX current policy rejects a legal classification absent from the source', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    source: 'prefill',
    queuedAt: '2026-07-13T16:38:51.152Z',
    targetText: 'Man filming women with Meta glasses while flirting gets confronted',
    comment: '동의 없이 안경으로 몰래 찍는 건 범죄나 다름없죠',
    grokContext: { summary: '스마트 안경 촬영 장면' },
    geminiReview: {
      finalJudge: {
        score: 100,
        dimensions: { context: 40 },
        passed: true,
        fatalError: false,
        qualityFlagsComplete: true,
        genericityFlagsComplete: true,
        sourceAnchorGrounded: true,
        flaggedQualityIssues: [],
      },
    },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('unsupported_legal_classification'));
});

test('TerafabX daily comment cadence targets 1000 and accelerates when behind pace', () => {
  const now = new Date('2026-07-11T00:18:00.000Z'); // 09:18 KST
  const commentHistory = Array.from({ length: 45 }, (_, index) => ({
    at: new Date(now.getTime() - index * 60_000).toISOString(),
    replyUrl: `https://x.com/terafabXai/status/${index + 1}`,
  }));
  const result = terafabxDailyCommentProgress({ commentHistory }, now);

  assert.equal(result.dailyTarget, 1000);
  assert.equal(result.postedToday, 45);
  assert.equal(result.baseIntervalMs, 64800);
  assert.equal(result.capacityPerDay, 1080);
  assert.equal(result.requiredPerActiveHour, 55.6);
  assert.ok(result.requiredIntervalMs < result.baseIntervalMs);
  assert.ok(result.behindBy > 0);
  assert.equal(result.reached, false);
});

test('TerafabX pending comments must satisfy the new short context-first policy', () => {
  const accepted = assessTerafabxCurrentCommentPolicy({
    comment: '종각역 안내판은 외국인 눈엔 더 복잡해 보이겠네요',
    grokContext: { summary: 'Grok이 종각역 안내판 원문의 내용과 반응 지점을 충분히 분석했다.', keyPoints: ['종각역 안내판의 복잡함'], rawPreview: 'grok-json', provider: 'web-context' },
    geminiReview: { finalJudge: { passed: true, fatalError: false, qualityFlagsComplete: true, flaggedQualityIssues: [], dimensions: { context: 36 } } },
  });
  const stale = assessTerafabxCurrentCommentPolicy({
    comment: '따뜻한 응원에 마음이 훈훈해지네요 작성자님도 행복한 하루 보내시고 여유롭게 재충전하는 시간 되세요',
    geminiReview: { finalJudge: { passed: true, fatalError: false, qualityFlagsComplete: true, flaggedQualityIssues: [], dimensions: { context: 28 } } },
  });

  assert.equal(accepted.ok, true);
  assert.equal(stale.ok, false);
  assert.ok(stale.errors.some((error) => error.startsWith('comment_too_long')));
  assert.ok(stale.errors.some((error) => error.startsWith('context_gate_failed')));
});

test('TerafabX current prefill policy quarantines a sub-90 independent score', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    source: 'prefill',
    queuedAt: '2026-07-13T15:52:59.460Z',
    comment: '영상 분위기가 위험한 매력이라는 뜻인 듯',
    geminiReview: { finalJudge: {
      score: 86,
      passed: true,
      fatalError: false,
      qualityFlagsComplete: true,
      genericityFlagsComplete: true,
      sourceAnchorGrounded: true,
      flaggedQualityIssues: [],
      dimensions: { context: 35 },
    } },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('independent_judge_score_below_threshold:86'));
});

test('TerafabX current policy rejects asking what an already visible meme is', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    source: 'prefill',
    queuedAt: '2026-07-13T16:05:20.000Z',
    targetText: 'ㅋㅋㅋㅋ 너무 웃기다 이 짤이',
    comment: '대체 무슨 짤이길래 이렇게 웃겨',
    grokContext: { summary: '인용된 짤을 보고 크게 웃는 게시물이다.', keyPoints: ['인용 짤'], rawPreview: 'grok.com' },
    geminiReview: { finalJudge: {
      score: 100,
      passed: true,
      fatalError: false,
      qualityFlagsComplete: true,
      genericityFlagsComplete: true,
      sourceAnchorGrounded: true,
      flaggedQualityIssues: [],
      dimensions: { context: 40 },
    } },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('visible_subject_unknown_question'));
});

test('TerafabX current policy rejects asking what will appear in an attached video', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    source: 'prefill',
    queuedAt: '2026-07-13T16:15:20.000Z',
    targetText: '실험용 영상2',
    visibleMediaCount: 1,
    comment: '테스트 영상이라니 뭐가 나올지 궁금하다',
    grokContext: { summary: '실험용 영상이 첨부된 게시물이다.', keyPoints: ['첨부 영상'], rawPreview: 'grok.com' },
    geminiReview: { finalJudge: {
      score: 100,
      passed: true,
      fatalError: false,
      qualityFlagsComplete: true,
      genericityFlagsComplete: true,
      sourceAnchorGrounded: true,
      flaggedQualityIssues: [],
      dimensions: { context: 40 },
    } },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('visible_subject_unknown_question'));
});

test('TerafabX final judge explicitly treats generic duty statements as headline tone', () => {
  const prompt = terafabxGeminiBatchFinalJudgePrompt([{
    target: { url: 'https://x.com/example/status/1', targetText: '임산부석에 짐이 놓여 있다' },
    prepared: { comment: '임산부석 비워두는 배려가 필요합니다' },
    grokContext: { summary: '임산부석 배려 문제다.', keyPoints: ['임산부석'] },
  }]);

  assert.match(prompt, /배려가 필요합니다/);
  assert.match(prompt, /당위적 결론/);
  assert.match(prompt, /headline_tone=true/);
});

test('TerafabX pending comments reject Grok text fallback even for legacy prefill', () => {
  const result = assessTerafabxCurrentCommentPolicy({
    at: '2026-07-12T05:00:00.000Z',
    comment: '원문만 보고 만든 댓글은 게시하지 않아요',
    grokContext: {
      summary: 'Grok 문맥 분석 실패 후 원문 텍스트를 직접 사용한다. 원문: 테스트',
      keyPoints: ['원문 핵심 문장: 테스트'],
      rawPreview: 'local_text_context_after_grok_failure',
    },
    geminiReview: {
      finalJudge: {
        passed: true,
        fatalError: false,
        dimensions: { context: 40 },
      },
    },
  });

  assert.equal(result.ok, false);
  assert.ok(result.errors.includes('grok_context_fallback'));
});

test('TerafabX comment monitor detects a 10-minute throughput shortfall and independent judge failure', () => {
  const now = new Date('2026-07-11T00:00:00.000Z'); // 09:00 KST
  const state = {
    commentEnabled: true,
    lastCommentRunAt: '2026-07-10T23:59:00.000Z',
    lastCommentStatus: 'ok',
    pendingCommentPosts: [{ targetUrl: 'https://x.com/example/status/3', queuedAt: '2026-07-10T23:58:00.000Z' }],
    commentHistory: [
      { comment: '원문의 구체적인 장면을 잘 짚은 답글', replyUrl: 'https://x.com/terafabXai/status/2', postedAt: '2026-07-10T23:58:00.000Z', geminiReview: { score: 100, finalJudge: { score: 82 } } },
      { comment: '두 번째 자연스러운 답글', replyUrl: 'https://x.com/terafabXai/status/1', postedAt: '2026-07-10T23:54:00.000Z', geminiReview: { score: 10, finalJudge: { score: 95 } } },
    ],
  };

  const result = evaluateTerafabxCommentWorkflow(state, { now, windowMs: 10 * 60 * 1000, quiet: false });

  assert.equal(result.targetInWindow, 10);
  assert.equal(result.postedInWindow, 2);
  assert.equal(result.status, 'degraded');
  assert.ok(result.findings.some((item) => item.type === 'throughput_below_target'));
  assert.ok(result.findings.some((item) => item.type === 'daily_pace_below_target'));
  assert.ok(result.findings.some((item) => item.type === 'independent_judge_failures'));
});

test('TerafabX comment quality feedback ignores Gemini self score and learns deterministic cliche rules', () => {
  const feedback = deriveTerafabxCommentQualityFeedback([{
    comment: '작성자님도 재충전의 시간 보내세요',
    geminiReview: { score: 10, finalJudge: { score: 94 } },
  }]);

  assert.equal(feedback.averageIndependentScore, 94);
  assert.equal(feedback.clicheCommentCount, 1);
  assert.ok(feedback.rules.some((rule) => rule.includes('작성자님')));
  assert.ok(feedback.rules.some((rule) => rule.includes('재충전의 시간')));
});

test('TerafabX comment monitor suspends throughput alerts during quiet posting hours', () => {
  const result = evaluateTerafabxCommentWorkflow({ commentEnabled: true, pendingCommentPosts: [], commentHistory: [] }, {
    now: new Date('2026-07-10T17:00:00.000Z'), // 02:00 KST
  });

  assert.equal(result.quiet, true);
  assert.equal(result.targetInWindow, 0);
  assert.equal(result.status, 'quiet');
  assert.ok(!result.findings.some((item) => item.type === 'throughput_below_target'));
});

test('TerafabX comment monitor still requests prefill during quiet posting hours', () => {
  const result = evaluateTerafabxCommentWorkflow({ commentEnabled: true, pendingCommentPosts: [], commentHistory: [] }, {
    now: new Date('2026-07-10T17:00:00.000Z'), // 02:00 KST
  });

  assert.equal(result.quiet, true);
  assert.equal(shouldTerafabxCommentMonitorRequestPrefill(
    { commentEnabled: true },
    result,
    { targetCount: 200, prefillBusy: false, manualActionPending: false },
  ), true);
});

test('TerafabX monitor keeps running but suppresses Grok prefill until the displayed quota reset date', () => {
  const {
    isTerafabxGrokQuotaBackoffActive,
    parseTerafabxGrokQuotaRetryAt,
    shouldTerafabxCommentMonitorRequestPrefill,
  } = require('../mirror_server.js');
  const now = new Date('2026-07-13T18:00:00.000Z');
  const retryAt = parseTerafabxGrokQuotaRetryAt('주간 한도에 도달했습니다 7월 19일에 초기화됩니다.', now);
  const state = {
    commentEnabled: true,
    lastCommentPrefillGrokMode: TERAFABX_GROK_CONTEXT_MODE,
    lastCommentPrefillQuotaLimited: true,
    lastCommentPrefillQuotaRetryAt: retryAt,
  };
  const evaluation = { pendingCount: 21, daily: { reached: false }, quiet: true };

  assert.equal(retryAt, '2026-07-18T15:05:00.000Z');
  assert.equal(isTerafabxGrokQuotaBackoffActive(state, now.getTime()), true);
  assert.equal(isTerafabxGrokQuotaBackoffActive({ ...state, lastCommentPrefillGrokMode: null }, now.getTime()), false);
  assert.equal(shouldTerafabxCommentMonitorRequestPrefill(state, evaluation, {
    targetCount: 200,
    nowMs: now.getTime(),
  }), false);
  assert.equal(shouldTerafabxCommentMonitorRequestPrefill(state, evaluation, {
    targetCount: 200,
    nowMs: Date.parse('2026-07-18T15:06:00.000Z'),
  }), true);
  assert.deepEqual(terafabxGrokQuotaMonitorFinding(state, evaluation, {
    targetCount: 200,
    nowMs: now.getTime(),
  }), {
    type: 'grok_quota_limited',
    severity: 'error',
    error: 'Grok 사용 한도로 Prefill 생성이 일시 중지되었습니다.',
    retryAt,
    selected: 0,
    failed: 0,
  });
  assert.equal(terafabxGrokQuotaMonitorFinding(state, evaluation, {
    targetCount: 200,
    nowMs: Date.parse('2026-07-18T15:06:00.000Z'),
  }), null);
});

test('Grok context batch validates the editor and clicks submit after one keyboard fill', () => {
  const commands = buildGrokBatchCommands('한 줄\n심사', 'https://x.com/i/grok', 60000, () => 0);

  assert.deepEqual(commands.slice(0, 6), [
    'batch',
    '--bail',
    'open https://x.com/i/grok',
    'wait 1800',
    'reload',
    'wait 4200',
  ]);
  assert.ok(commands[6].startsWith('eval -b '));
  const submitCommand = commands.find((command) => command.startsWith('eval -b ') && Buffer.from(command.slice('eval -b '.length), 'base64').toString('utf8').includes('contenteditable'));
  assert.ok(submitCommand);
  const submitScript = Buffer.from(submitCommand.slice('eval -b '.length), 'base64').toString('utf8');
  assert.match(submitScript, /contenteditable/);
  assert.match(submitScript, /한 줄\\n심사/);
  const responseReadCommand = commands.find((command) => command.startsWith('eval -b ') && Buffer.from(command.slice('eval -b '.length), 'base64').toString('utf8').includes('stableCount'));
  assert.ok(responseReadCommand);
  const responseReadScript = Buffer.from(responseReadCommand.slice('eval -b '.length), 'base64').toString('utf8');
  assert.match(responseReadScript, /'\[class\*="r-bnwqim"\]\[class\*="r-11niif6"\]'/);
  assert.match(responseReadScript, /cleanPrompt = clean\(prompt\)/);
  assert.match(responseReadScript, /textFingerprint\.includes\(promptFingerprint\.slice/);
  assert.match(responseReadScript, /주간 한도에 도달/);
  assert.match(responseReadScript, /stage: 'quota'/);
  assert.ok(commands.includes('press Control+a'));
  assert.ok(commands.includes('press Backspace'));
  assert.equal(commands.filter((command) => command.startsWith('keyboard inserttext ')).length, 1);
  assert.ok(commands.some((command) => command.startsWith('keyboard inserttext ') && command.includes('한 줄 심사')));
  assert.ok(!commands.some((command) => command.startsWith('keyboard inserttext ') && command.includes('\\n')));
  assert.ok(!commands.includes('press Enter'));
  const sendCommand = commands.find((command) => command.startsWith('eval -b ') && Buffer.from(command.slice('eval -b '.length), 'base64').toString('utf8').includes('chat-submit'));
  assert.ok(sendCommand);
  const sendScript = Buffer.from(sendCommand.slice('eval -b '.length), 'base64').toString('utf8');
  assert.match(sendScript, /PROMPT_INPUT_MISMATCH/);
  assert.match(sendScript, /submit\.click\(\)/);
  assert.ok(commands.some((command) => command.startsWith('eval -b ')));
  assert.ok(!commands.some((command) => command.startsWith('find placeholder ')));
  assert.ok(!commands.some((command) => command.includes('grok.com/')));
});

test('Grok prompt echo detection handles whitespace normalization and duplication', () => {
  const prompt = '너는 X 원문 문맥 분석기다.\n반드시 JSON 배열만 반환한다.\n원문 URL 10개를 분석한다.';

  assert.equal(isGrokPromptEcho(`  ${prompt.replace(/\n/g, '   ')}  ${prompt}`, prompt), true);
  assert.equal(isGrokPromptEcho(prompt.replace(/\n/g, 'n'), prompt), true);
  assert.equal(isGrokPromptEcho('[{"index":0,"summary":"고양이가 빠르게 달려온다"}]', prompt), false);
});

test('TerafabX Grok context automation defaults to grok.com headless', () => {
  assert.equal(DEFAULT_GROK_URL, 'https://grok.com/');
  assert.equal(require('../mirror_server.js').TERAFABX_GROK_WEB_URL, 'https://grok.com/');
});

test('Grok individual context prompt stays compact for the quick path', () => {
  const prompt = require('../mirror_server.js').terafabxGrokContextPrompt({
    url: 'https://x.com/example/status/123',
    targetText: '고양이가 상자 안으로 뛰어드는 짧은 영상',
    mediaCount: 1,
  });

  assert.ok(prompt.length < 2200, `prompt length=${prompt.length}`);
  assert.match(prompt, /문맥.*공개 답글 초안/);
  assert.match(prompt, /원문에 없는 사실/);
  assert.match(prompt, /gctx-[0-9a-f-]{12,}/);
  assert.doesNotMatch(prompt, /감정 회계/);
});

test('Grok history recovery is bound to the current request marker', () => {
  const marker = 'gctx-22f52c83-5563-4898-a570-88a26db55604';
  const script = buildGrokHistoryRecoveryEvalScript(marker);
  assert.match(script, /a\[href\*="\/c\/"\]/);
  assert.match(script, new RegExp(marker));
  assert.match(script, /includes\(marker\)/);
});

test('Grok headless browser leaves user agent ownership to the system Chrome binary', () => {
  const invocation = agentBrowserInvocation(['open', 'https://x.com/i/grok'], {
    session: 'ua-test',
    userAgent: 'Mozilla/5.0 Chrome/149.0.0.0',
  });
  const userAgentIndex = invocation.args.indexOf('--user-agent');
  const executableIndex = invocation.args.indexOf('--executable-path');

  assert.equal(userAgentIndex, -1);
  assert.equal(invocation.args[executableIndex + 1], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.ok(invocation.args.includes('--lang=ko-KR,--window-size=1440,900'));
});

test('launchd resolves npx beside the active Node binary and keeps agent-browser arguments', () => {
  const resolved = resolveAgentBrowserBin({
    configured: '',
    execPath: '/opt/homebrew/bin/node',
    existsSync: (candidate) => candidate === '/opt/homebrew/bin/npx',
  });
  assert.equal(resolved, '/opt/homebrew/bin/npx');
  assert.deepEqual(agentBrowserCommandArgs(['--session', 'worker'], resolved), [
    '--yes',
    'agent-browser',
    '--session',
    'worker',
  ]);
});

test('Gemini workers isolate agent-browser daemons by CDP resource', () => {
  const first = geminiAgentBrowserInvocation('http://127.0.0.1:9264', ['open', 'https://gemini.google.com/app'], {
    bin: '/opt/homebrew/bin/npx',
  });
  const secondNamespace = geminiAgentBrowserNamespace('http://127.0.0.1:9265');

  assert.match(first.namespace, /^gm-[0-9a-f]{12}$/);
  assert.notEqual(first.namespace, secondNamespace);
  assert.deepEqual(first.args.slice(0, 6), [
    '--yes',
    'agent-browser',
    '--session',
    first.namespace,
    '--cdp',
    'http://127.0.0.1:9264',
  ]);
});

test('Grok state sync uses its own short agent-browser daemon namespace', () => {
  const first = terafabxGrokStateAgentBrowserNamespace(9224);
  const second = terafabxGrokStateAgentBrowserNamespace(9225);
  assert.match(first, /^tg-state-[0-9a-f]{12}$/);
  assert.notEqual(first, second);
});

test('Grok worker treats an absolute npx path as the npx launcher', () => {
  const invocation = agentBrowserInvocation(['open', 'https://grok.com/'], {
    bin: '/opt/homebrew/bin/npx',
    session: 'absolute-npx-test',
  });
  assert.equal(invocation.bin, '/opt/homebrew/bin/npx');
  assert.deepEqual(invocation.args.slice(0, 2), ['--yes', 'agent-browser']);
});

test('Grok worker uses a deterministic project-owned Chrome profile', () => {
  const profileDir = agentBrowserProfileDir('cleanup-owner-test', {
    profileRoot: '/tmp/thread-dashboard-owned-grok',
  });
  const invocation = agentBrowserInvocation(['open', 'https://grok.com/'], {
    bin: '/opt/homebrew/bin/npx',
    session: 'cleanup-owner-test',
    profileRoot: '/tmp/thread-dashboard-owned-grok',
  });
  const profileIndex = invocation.args.indexOf('--profile');

  assert.equal(invocation.args[profileIndex + 1], profileDir);
  assert.match(profileDir, /\/tmp\/thread-dashboard-owned-grok\/tg-[0-9a-f]{12}$/);
});

test('Grok worker does not combine saved login state with a persistent profile', () => {
  const invocation = agentBrowserInvocation(['open', 'https://grok.com/'], {
    bin: '/opt/homebrew/bin/npx',
    session: 'state-login-test',
    state: '/tmp/terafabx-grok-state.json',
    profileRoot: '/tmp/thread-dashboard-owned-grok',
  });

  assert.equal(invocation.args.includes('--profile'), false);
  assert.equal(invocation.args[invocation.args.indexOf('--state') + 1], '/tmp/terafabx-grok-state.json');
});

test('Grok worker resumes the state-backed browser without switching to a profile', () => {
  const invocation = agentBrowserInvocation(['open', 'https://grok.com/'], {
    bin: '/opt/homebrew/bin/npx',
    session: 'state-resume-test',
    state: '',
    resume: true,
    profileRoot: '/tmp/thread-dashboard-owned-grok',
  });

  assert.equal(invocation.args.includes('--profile'), false);
  assert.equal(invocation.args.includes('--state'), false);
});

test('Grok cleanup selects only Chrome processes using its exact owned profile', () => {
  const profileDir = '/tmp/thread-dashboard-owned-grok/tg-123456789abc';
  const ps = [
    `101 1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=${profileDir} --headless=new`,
    `102 101 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper --user-data-dir=${profileDir}`,
    '103 1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --remote-debugging-port=9224 --user-data-dir=/Users/macmini/project/thread_dashboard/.data/chrome-profiles/gwajeuplupi-visible-9224',
    '104 1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/tmp/agent-browser-chrome-unowned',
  ].join('\n');

  assert.deepEqual(ownedGrokBrowserPidsFromPs(ps, profileDir, 999), [102, 101]);
  assert.deepEqual(ownedGrokBrowserPidsFromPs(ps, '/Users/macmini/project/thread_dashboard/.data/chrome-profiles/gwajeuplupi-visible-9224', 999), []);
});

test('Grok worker accepts a marker-bound JSON title even when Grok strips outer braces', () => {
  const marker = 'gctx-22f52c83-5563-4898-a570-88a26db55604';
  const strippedTitle = `"request_id":"${marker}","index":0,"context_summary":"원문 요약","reply":"좋은 답글"`;

  assert.equal(isGrokTitleResponse(strippedTitle, marker), true);
  assert.equal(isGrokTitleResponse(strippedTitle, 'gctx-other-request'), false);
  assert.equal(isGrokTitleResponse(`일반 페이지 ${marker}`, marker), false);
});

test('Grok worker reconstructs stripped title JSON before server validation', () => {
  const marker = 'gctx-5f93751e-cfa5-4eff-af5c-87ce451237e3';
  const strippedTitle = `"requestid":"${marker}","index":0,"contextsummary":"투자 손실과 추가 자금 고민","keypoints":"평단 275만원","추가 자금 2억","reply":"물타기 규모가 정말 크네요" - Grok`;

  assert.deepEqual(JSON.parse(normalizeGrokTitleResponse(strippedTitle, marker)), [{
    request_id: marker,
    index: 0,
    context_summary: '투자 손실과 추가 자금 고민',
    key_points: ['평단 275만원', '추가 자금 2억'],
    reply: '물타기 규모가 정말 크네요',
  }]);
});

test('launchd prepends the active Node directory to child process PATH', () => {
  assert.equal(
    ensureNodeExecutablePath('/usr/bin:/bin', '/opt/homebrew/bin/node'),
    '/opt/homebrew/bin:/usr/bin:/bin',
  );
  assert.equal(
    ensureNodeExecutablePath('/opt/homebrew/bin:/usr/bin', '/opt/homebrew/bin/node'),
    '/opt/homebrew/bin:/usr/bin',
  );
});

test('launchd Cellar Node path also prepends Homebrew bin so yt-dlp is found', () => {
  assert.equal(
    ensureNodeExecutablePath(
      '/usr/bin:/bin:/usr/sbin:/sbin',
      '/opt/homebrew/Cellar/node/26.7.0/bin/node',
    ),
    '/opt/homebrew/bin:/opt/homebrew/Cellar/node/26.7.0/bin:/usr/bin:/bin:/usr/sbin:/sbin',
  );
});

test('Grok namespace cleanup de-duplicates only valid daemon process ids', () => {
  assert.deepEqual(namespaceProcessIds('2871\n2884\n2871\ninvalid\n0\n'), [2871, 2884]);
});

test('Grok final judge chunks long polling so the browser command line stays bounded', () => {
  const chunks = buildGrokBatchCommandChunks('긴 심사', 'https://x.com/i/grok', 180000);

  assert.equal(chunks.length, 15);
  assert.equal(chunks[0][2], 'open https://x.com/i/grok');
  assert.ok(chunks.slice(1).every((commands) => commands.slice(0, 2).join(' ') === 'batch --bail'));
  assert.ok(chunks.every((commands, index) => commands.filter((command) => command.startsWith('eval -b ')).length <= (index === 0 ? 6 : 4)));
  assert.equal(chunks.flat().filter((command) => command.startsWith('eval -b ')).length, 62);
});

test('Grok final judge parses a done marker containing an apostrophe in the reason', () => {
  const payload = { response: '{"reason":"\'마음씨까지 예쁜\' 표현"}' };
  const raw = `Error: TERAFABX_GROK_DONE:${encodeURIComponent(JSON.stringify(payload))}`;

  assert.deepEqual(parseDoneMarker(raw), payload);
});

test('Threads text cleanup preserves short Korean no-space captions', () => {
  assert.equal(cleanThreadText('aa_size\n끌고가라\n1\n/', 'aa_size'), '끌고가라');
});

test('Threads text cleanup still drops unrelated handle-only recommendations', () => {
  assert.equal(
    cleanThreadText('aa_size\n끌고가라\ndestination_now_\n1\n/', 'aa_size', ['destination_now_']),
    '끌고가라',
  );
});

// Regression: @doorlock_videopone/DbASteVEwvG was truncated at the bare `BTS` line.
test('Threads text cleanup preserves bare Latin tokens inside a multiline caption', () => {
  const raw = [
    'doorlock_videopone',
    '스페인 아르헨티나',
    '월드컵 결승전',
    'BTS',
    '만나',
    '신나하는',
    '아이쇼스피드',
    '미친듯이 좋아하네 ㅋㅋ',
  ].join('\n');

  assert.equal(
    cleanThreadText(raw, 'doorlock_videopone'),
    '스페인 아르헨티나\n월드컵 결승전\nBTS\n만나\n신나하는\n아이쇼스피드\n미친듯이 좋아하네 ㅋㅋ',
  );
});

test('Threads social-line classification requires explicit or DOM-confirmed handle evidence', () => {
  assert.equal(classifyThreadSocialLine('doorlock_videopone', 'doorlock_videopone'), 'expected_handle');
  assert.equal(classifyThreadSocialLine('@destination_now_', 'doorlock_videopone'), 'explicit_handle');
  assert.equal(classifyThreadSocialLine('destination_now_', 'doorlock_videopone', ['destination_now_']), 'confirmed_handle');
  assert.equal(classifyThreadSocialLine('BTS', 'doorlock_videopone'), 'content');
});

test('X schedule verification retries a transient list-load failure before declaring failure', () => {
  assert.equal(scheduledVerificationAttemptDisposition({ error: new Error('X schedule 로딩 실패'), attempt: 0, maxAttempts: 6 }), 'retry');
  assert.equal(scheduledVerificationAttemptDisposition({ assessmentStatus: 'ok', attempt: 1, maxAttempts: 6 }), 'verified');
  assert.equal(scheduledVerificationAttemptDisposition({ assessmentStatus: 'title_missing', attempt: 1, maxAttempts: 6 }), 'repair');
  assert.equal(scheduledVerificationAttemptDisposition({ assessmentStatus: 'title_mismatch', attempt: 1, maxAttempts: 6 }), 'repair');
  assert.equal(scheduledVerificationAttemptDisposition({ error: new Error('X schedule 로딩 실패'), attempt: 5, maxAttempts: 6 }), 'fail');
});

test('X schedule list is usable when real schedule rows coexist with a stale retry banner', () => {
  const state = xPageReadyState({
    bodyText: '다시 시도\n2026년 7월 21일 오전 12:35에 전송 예정\n스페인 아르헨티나',
    articleCount: 5,
    scheduleMarkerCount: 1,
    accountText: '@terafabXai',
  }, 'schedule');

  assert.equal(state.errorVisible, true);
  assert.equal(state.ready, true);
});

test('X schedule wait does not abort on an incidental 429 before rows appear', () => {
  const loading = xPageReadyState({
    bodyText: '예약 게시물',
    scheduleMarkerCount: 0,
    rateLimited: true,
  }, 'schedule');
  assert.equal(loading.ready, false);
  assert.equal(shouldAbortXPageReadyForRateLimit(loading, 'schedule'), false);
  assert.equal(shouldAbortXPageReadyForRateLimit({ rateLimited: true, ready: false }, 'page'), true);
  assert.equal(shouldAbortXPageReadyForRateLimit({ rateLimited: true, ready: true }, 'schedule'), false);
});

test('X schedule list remains verifiable when a background request is rate-limited after rows loaded', () => {
  const state = xPageReadyState({
    bodyText: '2026년 7월 21일 오전 12:35에 전송 예정\n스페인 아르헨티나',
    articleCount: 5,
    scheduleMarkerCount: 1,
    accountText: '@terafabXai',
    rateLimited: true,
  }, 'schedule');

  assert.equal(state.rateLimited, true);
  assert.equal(state.ready, true);
});

test('X schedule dialog classifies a title-only route as a loading shell', () => {
  assert.equal(classifyXScheduleDialogState({
    url: 'https://x.com/compose/post/schedule',
    bodyText: '예약 게시물',
    requiredFieldCount: 0,
    visibleFieldCount: 0,
  }), 'loading_shell');
});

test('X schedule recovery waits, reopens once, then fails boundedly', () => {
  assert.equal(xScheduleRecoveryAction({ state: 'loading_shell', elapsedMs: 10_000, reopenCount: 0, waitLimitMs: 45_000 }), 'wait');
  assert.equal(xScheduleRecoveryAction({ state: 'loading_shell', elapsedMs: 45_000, reopenCount: 0, waitLimitMs: 45_000 }), 'reopen');
  assert.equal(xScheduleRecoveryAction({ state: 'loading_shell', elapsedMs: 45_000, reopenCount: 1, waitLimitMs: 45_000 }), 'fail');
  assert.equal(xScheduleRecoveryAction({ state: 'ready', elapsedMs: 0, reopenCount: 0, waitLimitMs: 45_000 }), 'continue');
});

test('X schedule dialog reports a relevant 429 before generic loading shell', () => {
  assert.equal(classifyXScheduleDialogState({
    url: 'https://x.com/compose/post/schedule',
    bodyText: '예약 게시물',
    requiredFieldCount: 0,
    visibleFieldCount: 0,
    relevantRateLimitUrl: 'https://x.com/i/api/graphql/example',
  }), 'rate_limited');
});

test('auto schedule releases only reservations that failed before X submission started', () => {
  assert.equal(shouldReleaseReservedScheduleSlot(new Error('schedule dialog failed')), true);
  assert.equal(shouldReleaseReservedScheduleSlot(new Error('local database failed'), { submissionCompleted: true }), false);

  const uncertain = new Error('post-submit verification failed');
  uncertain.xScheduleSubmissionStarted = true;
  assert.equal(shouldReleaseReservedScheduleSlot(uncertain), false);
});

test('X composer validation rejects duplicated text after the expected title', () => {
  const expected = '스페인 아르헨티나\n월드컵 결승전';
  assert.equal(composerTextMatchesExpected(expected, expected), true);
  assert.equal(composerTextMatchesExpected(expected, `${expected}\n${expected}\nBTS`), false);
});

test('X composer replacement clears DraftJS state before inserting text', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  assert.match(source, /commands:\s*\["selectAll"\]/);
  assert.match(source, /commands:\s*\["deleteBackward"\]/);
});

test('Threads exact embedded caption replaces a truncated DOM fallback', () => {
  assert.equal(selectThreadSourceText({
    domText: '스페인 아르헨티나\n월드컵 결승전',
    embeddedCaption: '스페인 아르헨티나\n월드컵 결승전\n\nBTS\n만나\n신나하는\n아이쇼스피드\n\n미친듯이 좋아하네 ㅋㅋ',
  }), '스페인 아르헨티나\n월드컵 결승전\n\nBTS\n만나\n신나하는\n아이쇼스피드\n\n미친듯이 좋아하네 ㅋㅋ');
});

test('Threads empty-reply UI is removed from DOM extraction and exact-caption selection', () => {
  const caption = [
    '일본 지진으로 난리난 코스트코 라는데..',
    '재난영화의 한장면 같아...',
    '아이 울음소리도 들리고 얼마나 무서울까😭',
    '큰 피해 없길 간절히 기도합니다🙏',
  ].join('\n');
  const contaminated = `${caption}\n아직 답글이 없습니다`;

  assert.equal(cleanThreadText(`saemi.home\n${contaminated}`, 'saemi.home'), caption);
  assert.equal(selectThreadSourceText({
    domText: contaminated,
    embeddedCaption: caption,
  }), caption);
});

test('Threads posting override removes a previously persisted empty-reply UI line', () => {
  assert.equal(
    cleanThreadTextOverride('털 빗기 싫어하는 댕댕이들 있잖아 ㅠㅠ\n아직 답글이 없습니다'),
    '털 빗기 싫어하는 댕댕이들 있잖아 ㅠㅠ',
  );
  assert.equal(cleanThreadTextOverride('No replies yet'), '');
});

test('Threads translated DOM text is not replaced by a different embedded source caption', () => {
  assert.equal(selectThreadSourceText({
    domText: '고양이가 상자를 열고 놀라는 장면',
    embeddedCaption: 'A cat opens the box and looks surprised',
  }), '고양이가 상자를 열고 놀라는 장면');
});

// Regression: Threads embedded JSON exposed a hidden attachment/file label
// after the visible caption and it was mirrored into an X scheduled title.
test('Threads source selection removes a trailing standalone file label', () => {
  assert.equal(selectThreadSourceText({
    domText: '왜 세로로 쓰셨나요?',
    embeddedCaption: '왜 세로로 쓰셨나요?\nwadition.zip',
  }), '왜 세로로 쓰셨나요?');
});

test('Threads text cleanup removes trailing standalone file labels defensively', () => {
  assert.equal(
    cleanThreadText('hazelnut05170\n왜 세로로 쓰셨나요?\nwadition.zip', 'hazelnut05170'),
    '왜 세로로 쓰셨나요?',
  );
});

test('Threads text cleanup preserves a file-looking caption when it is the only content', () => {
  assert.equal(cleanThreadText('sample_author\nwadition.zip', 'sample_author'), 'wadition.zip');
  assert.equal(cleanThreadText('sample_author\n대리님이랑 뽀뽀할 뻔 했네요.jpg', 'sample_author'), '대리님이랑 뽀뽀할 뻔 했네요.jpg');
  assert.equal(cleanThreadText('sample_author\n첨부 파일\nwadition.zip\n설치해 주세요', 'sample_author'), '첨부 파일\nwadition.zip\n설치해 주세요');
});

// Regression: a Threads topic/community label was included in an auto-scheduled title.
// Found by /investigate on 2026-07-10.
test('Threads text cleanup removes DOM-confirmed topic labels', () => {
  const raw = 'kbap_star\n유머\n여행가서 역관광하는 빠니보틀ㅋㅋ\n출처:빠니보틀';

  assert.equal(
    cleanThreadText(raw, 'kbap_star', ['유머']),
    '여행가서 역관광하는 빠니보틀ㅋㅋ\n출처:빠니보틀',
  );
});

test('Threads text cleanup preserves the same text when it is not a DOM topic label', () => {
  assert.equal(cleanThreadText('kbap_star\n유머', 'kbap_star'), '유머');
});

test('Threads text cleanup removes multiple normalized topic labels', () => {
  const raw = 'sample_author\n  여행   이야기  \n오늘 다녀온 곳';

  assert.equal(cleanThreadText(raw, 'sample_author', ['여행 이야기']), '오늘 다녀온 곳');
});

test('Threads text cleanup removes translation UI labels from translated titles', () => {
  const raw = 'foreign_author\n번역 보기\n한국어로 번역된 제목입니다\n원본 보기\nAI 정보';

  assert.equal(cleanThreadText(raw, 'foreign_author'), '한국어로 번역된 제목입니다');
});

test('Threads text cleanup removes media playback song metadata from the title', () => {
  const caption = '요즘 수저 개념이래~! 😉😉\n난 어차피 그지라ㅋㅋㅋㅋㅋㅋㅋㅋ';
  const raw = `${caption}\n듣기만 해도 부자 되는 음악 · 조빈`;

  assert.equal(
    cleanThreadText(raw, 'sample_author'),
    caption,
  );
});

// Regression: video-only repost attribution was treated as the post title.
// @bloneattheroots/Dal3tqdDMPM links mingliu0107 inside the media card.
test('Threads text cleanup removes DOM-confirmed media source attribution', () => {
  assert.equal(
    cleanThreadText('bloneattheroots\nmingliu0107', 'bloneattheroots', ['mingliu0107']),
    '',
  );
});

test('Threads linked inline media owner is excluded from translated post text', () => {
  const attributionLabels = linkedThreadMediaAttributionLabels({
    text_post_app_info: {
      linked_inline_media: {
        user: { username: 'kwpawtrips' },
      },
    },
  });
  const translated = '저는 정말로 그들이 개를 데리러 가는 버스가 있다는 것을 몰랐어요, 얼마나 귀여운지 🥰\nkwpawtrips';

  assert.deepEqual(attributionLabels, ['kwpawtrips']);
  assert.equal(
    cleanThreadText(translated, 'anidiazkings', attributionLabels),
    '저는 정말로 그들이 개를 데리러 가는 버스가 있다는 것을 몰랐어요, 얼마나 귀여운지 🥰',
  );
});

test('Threads text cleanup preserves a single-token foreign caption without DOM attribution evidence', () => {
  assert.equal(cleanThreadText('sample_author\nBeautiful', 'sample_author'), 'Beautiful');
});

// Regression: Threads body fallback included the post date between the handle and caption.
// Found on @artunni_ DaKXT38GS7U on 2026-07-11.
test('Threads text cleanup removes standalone ISO post-date metadata', () => {
  assert.equal(
    cleanThreadText('artunni_\n2026-06-29\n울 집에 이렁거 있음', 'artunni_'),
    '울 집에 이렁거 있음',
  );
});

test('Threads text cleanup preserves dates that are part of the actual caption', () => {
  assert.equal(
    cleanThreadText('artunni_\n2026-06-29에 이사했어요', 'artunni_'),
    '2026-06-29에 이사했어요',
  );
});

test('Threads media extraction rejects images owned by nested reply articles', () => {
  const rootImage = {
    kind: 'image', src: 'https://cdninstagram.com/root.jpg', top: 300, left: 0,
    width: 640, height: 480, rootOwned: true, matchesTargetPost: true, belowHandle: true,
  };
  const replyImage = {
    kind: 'image', src: 'https://cdninstagram.com/reply.jpg', top: 900, left: 0,
    width: 461, height: 250, rootOwned: false, matchesTargetPost: false, belowHandle: true,
  };

  const result = selectRootPostMediaCandidates([replyImage, rootImage]);

  assert.deepEqual(result.selectedMedia.map((item) => item.src), [rootImage.src]);
});

test('Threads video first-frame posters are not posted as photos when video exists', () => {
  const posterEfg = Buffer.from(JSON.stringify({
    vencode_tag: 'CAROUSEL_ITEM.xpids.640.sdr.video_first_frame_thumbnail.C3',
  })).toString('base64');
  const poster = {
    kind: 'image',
    src: `https://scontent.cdninstagram.com/v/t51.71878-15/poster.jpg?efg=${posterEfg}`,
    top: 225, left: 0, width: 210, height: 280,
    rootOwned: true, matchesTargetPost: true, belowHandle: true,
  };
  const video = {
    kind: 'video',
    src: 'https://scontent.cdninstagram.com/o1/v/t16/f2/m84/clip.mp4',
    top: 225, left: 0, width: 210, height: 280,
    rootOwned: true, matchesTargetPost: true, belowHandle: true,
  };
  const photo = {
    kind: 'image',
    src: 'https://scontent.cdninstagram.com/v/t51.82787-15/real-photo.jpg',
    top: 225, left: 40, width: 210, height: 280,
    rootOwned: true, matchesTargetPost: true, belowHandle: true,
  };

  assert.equal(isThreadsVideoPosterUrl(poster.src), true);
  assert.equal(isThreadsVideoPosterUrl(photo.src), false);

  const result = selectRootPostMediaCandidates([poster, photo, video]);
  assert.deepEqual(result.selectedMedia.map((item) => item.kind), ['video', 'image']);
  assert.deepEqual(result.selectedMedia.map((item) => item.src), [video.src, photo.src]);
});

test('orphan Threads video posters are dropped instead of posting stills', () => {
  const poster = {
    kind: 'image',
    src: 'https://scontent.cdninstagram.com/v/t51.71878-15/poster.jpg?stp=dst-jpg_e15_tt6&efg=video_first_frame_thumbnail',
    top: 100, left: 0, width: 210, height: 280,
    rootOwned: true, matchesTargetPost: true, belowHandle: true,
  };
  const result = selectRootPostMediaCandidates([poster]);
  assert.equal(result.selectedMedia.length, 0);
});

test('a video+photo carousel whose video slide lacks a DOM src recovers the video from embedded JSON', () => {
  const videoUrl = 'https://scontent.cdninstagram.com/o1/v/t16/f2/m84/clip.mp4';
  const photo1 = 'https://scontent.cdninstagram.com/v/t51.82787-15/photo-1.jpg';
  const photo2 = 'https://scontent.cdninstagram.com/v/t51.82787-15/photo-2.jpg';
  const embeddedMedia = threadsEmbeddedPostMedia({
    code: 'DeVqNOZk1Rs',
    media_type: 8,
    carousel_media: [
      { media_type: 2, video_versions: [{ url: videoUrl }], image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/v/t51.71878-15/poster.jpg' }] } },
      { media_type: 1, image_versions2: { candidates: [{ url: photo1 }] } },
      { media_type: 1, image_versions2: { candidates: [{ url: photo2 }] } },
    ],
  });
  assert.deepEqual(embeddedMedia.map((item) => item.kind), ['video', 'image', 'image']);

  const resolved = resolveThreadsExtractedMedia({
    videoUrls: [],
    imageUrls: ['https://dom/photo-1.jpg', 'https://dom/photo-2.jpg'],
    mediaUrls: ['https://dom/photo-1.jpg', 'https://dom/photo-2.jpg'],
    embeddedMedia,
  });
  assert.equal(resolved.source, 'embedded_json');
  assert.deepEqual(resolved.videoUrls, [videoUrl]);
  assert.deepEqual(resolved.mediaUrls, [videoUrl, photo1, photo2]);

  const missing = resolveThreadsExtractedMedia({
    videoUrls: [],
    imageUrls: [photo1],
    mediaUrls: [photo1],
    embeddedMedia: [{ kind: 'video', src: '' }, { kind: 'image', src: photo1 }],
  });
  assert.equal(missing.source, 'dom');
  assert.equal(missing.expectedVideoCount > missing.videoUrls.length, true);

  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  const extractBlock = source.slice(
    source.indexOf('async function extractThreadPost'),
    source.indexOf('async function discoverThreadsTimeline'),
  );
  assert.match(extractBlock, /videoUrls\.length < resolvedMedia\.expectedVideoCount/);
  assert.match(extractBlock, /사진만 저장하지 않습니다/);
  assert.match(extractBlock, /threads_video_resolved_from_network/);
  assert.match(extractBlock, /blobVideoCount/);
});

test('blob-only Threads video DOM recovers https mp4 from network and does not post the poster', () => {
  const blob = 'blob:https://www.threads.com/95eb436f-bcc2-483f-8c5f-4198d6d63c23';
  const poster = 'https://scontent-ssn1-1.cdninstagram.com/v/t51.82787-15/844252602_poster.jpg?stp=dst-jpg_e15_tt6';
  const mp4Short = 'https://scontent-ssn1-1.cdninstagram.com/o1/v/t2/f2/m78/clip-low.mp4';
  const mp4High = 'https://scontent-ssn1-1.cdninstagram.com/o1/v/t2/f2/m367/clip-high-quality-longer-url.mp4?_nc_cat=109';
  const mp4Range = `${mp4High}&bytestart=100&byteend=200`;

  assert.equal(isThreadsBlobMediaUrl(blob), true);
  assert.equal(isThreadsNetworkVideoUrl(mp4High), true);
  assert.equal(isThreadsNetworkVideoUrl(poster), false);
  assert.equal(normalizeThreadsNetworkVideoUrl(mp4Range), mp4High);
  assert.equal(countThreadsBlobVideos({
    videos: [blob],
    selectedMedia: [{ kind: 'video', src: blob }],
    diagnostics: { mediaCandidates: [{ kind: 'video', src: blob }] },
  }), 1);

  const page = {
    events: [
      { method: 'Network.responseReceived', params: { response: { url: mp4Short } } },
      { method: 'Network.requestWillBeSent', params: { request: { url: mp4Range } } },
      { method: 'Network.responseReceived', params: { response: { url: poster } } },
    ],
  };
  const networkVideoUrls = collectThreadsNetworkVideoUrls(page, [mp4High, poster]);
  assert.deepEqual(networkVideoUrls, [mp4High, mp4Short]);

  // unique() strips blob:, leaving empty DOM video URLs — the previous failure mode.
  const resolved = resolveThreadsExtractedMedia({
    videoUrls: [],
    imageUrls: [poster],
    mediaUrls: [],
    embeddedMedia: [],
    networkVideoUrls,
    blobVideoCount: 1,
  });
  assert.equal(resolved.source, 'network');
  assert.deepEqual(resolved.videoUrls, [mp4High]);
  assert.deepEqual(resolved.mediaUrls, [mp4High]);
  assert.equal(resolved.expectedVideoCount, 1);
  assert.deepEqual(resolved.imageUrls, []);
  assert.deepEqual(resolved.networkMediaUrls, [mp4High, mp4Short]);

  const stillMissing = resolveThreadsExtractedMedia({
    videoUrls: [],
    imageUrls: [poster],
    mediaUrls: [],
    embeddedMedia: [],
    networkVideoUrls: [],
    blobVideoCount: 1,
  });
  assert.equal(stillMissing.source, 'dom');
  assert.equal(stillMissing.expectedVideoCount, 1);
  assert.equal(stillMissing.videoUrls.length, 0);
});

test('image-only Threads root does not borrow a reply video from the network log', () => {
  // 2026-11-27 @bowiekeith374/post/DgL4WFlCE9j: root = 1 image, replies played 7 videos.
  const photo = 'https://scontent-ssn1-1.cdninstagram.com/v/t51.82787-15/924982685_root_n.jpg?stp=dst-jpg_e35_tt6';
  const replyVideo = 'https://scontent-ssn1-1.cdninstagram.com/o1/v/t2/f2/m367/reply-video.mp4?_nc_cat=102';
  const resolved = resolveThreadsExtractedMedia({
    videoUrls: [], imageUrls: [photo], mediaUrls: [photo], embeddedMedia: [], networkVideoUrls: [replyVideo], blobVideoCount: 0,
  });
  assert.equal(resolved.source, 'dom');
  assert.deepEqual(resolved.mediaUrls, [photo]);
  assert.deepEqual(resolved.videoUrls, []);
  // A dropped root poster is still evidence of a root video.
  const hinted = resolveThreadsExtractedMedia({
    videoUrls: [], imageUrls: [], mediaUrls: [], embeddedMedia: [], networkVideoUrls: [replyVideo], blobVideoCount: 0, rootVideoHint: true,
  });
  assert.equal(hinted.source, 'network');
});

test('Threads text-only post does not borrow a related reply image', () => {
  const replyImage = {
    kind: 'image', src: 'https://cdninstagram.com/reply.jpg', top: 919, left: 0,
    width: 461, height: 250, rootOwned: false, matchesTargetPost: false, belowHandle: true,
  };

  const result = selectRootPostMediaCandidates([replyImage]);

  assert.equal(result.rootCandidates.length, 0);
  assert.equal(result.selectedMedia.length, 0);
});

test('Threads body fallback rejects media below the root reply boundary', () => {
  const belowReplyComposer = {
    kind: 'image', src: 'https://cdninstagram.com/reply.jpg', top: 919, left: 0,
    width: 461, height: 250, rootOwned: true, matchesTargetPost: true,
    belowHandle: true, beforeRootBoundary: false,
  };

  const result = selectRootPostMediaCandidates([belowReplyComposer]);

  assert.equal(result.selectedMedia.length, 0);
});

test('X schedule cancel checkbox matches titles even when X strips emoji', () => {
  const needles = ['2026년 8월 30일', '오전 8:00에 전송 예정'];
  const checkboxText = '2026년 8월 30일 (일) 오전 8:00에 전송 예정 금요일이라 다들 눈 침침하지? 요 통통 뽀짝한 아기 손발 보고 안구정화해';
  const title = '금요일이라 다들 눈 침침하지? 요 통통 뽀짝한 아기 손발 보고 안구정화해 🥹❤️';
  assert.equal(xScheduledCheckboxMatches(checkboxText, needles, title), true);
  assert.equal(xScheduledCheckboxMatches(checkboxText, needles, title.slice(0, 80)), true);
  assert.equal(xScheduledCheckboxMatches(checkboxText, needles, '다른 제목입니다'), false);
  assert.equal(xScheduledCheckboxMatches(checkboxText, ['오전 7:00에 전송 예정'], title), false);
});

test('X schedule monitor finds the exact KST slot and accepts its title', () => {
  const scheduledAt = '2026-07-11T05:30:00.000Z';
  const entries = [{
    text: '2026년 7월 11일 (토) 오후 2:30에 전송 예정\n‘팀장님‘이라는 신기한 단어.\n0:08',
  }];

  assert.deepEqual(xScheduledTimeNeedles(scheduledAt), ['2026년 7월 11일', '오후 2:30에 전송 예정']);
  const entry = findXScheduledEntry(entries, scheduledAt);
  const result = assessXScheduledEntry({ textPreview: '‘팀장님‘이라는 신기한 단어.' }, entry);

  assert.equal(result.status, 'ok');
});

test('X schedule verification selects the matching title when a slot has multiple posts', () => {
  const scheduledAt = '2026-07-13T22:00:00.000Z';
  const entries = [
    { text: '2026년 7월 14일 (화) 오전 7:00에 전송 예정\n일론머스크가 말했다..' },
    { text: '2026년 7월 14일 (화) 오전 7:00에 전송 예정\n아 ..ㄹㅇ 눈물 버튼 눌림ㅠㅠ' },
    { text: '2026년 7월 14일 (화) 오전 7:00에 전송 예정\nㅋㅋ진짜 순수 그 자체?' },
  ];

  const entry = findXScheduledEntry(entries, scheduledAt, {
    textPreview: '아 ..ㄹㅇ 눈물 버튼 눌림ㅠㅠ',
    mediaCount: 2,
  });

  assert.equal(entry.text.includes('눈물 버튼'), true);
});

test('X schedule monitor rejects an unexpected standalone ISO date before the expected title', () => {
  const result = assessXScheduledEntry(
    { textPreview: '울 집에 이렁거 있음' },
    { text: '2026년 7월 11일 (토) 오후 3:30에 전송 예정\n2026-06-29\n울 집에 이렁거 있음' },
  );

  assert.equal(result.status, 'title_mismatch');
  assert.equal(result.unexpectedIsoDate, '2026-06-29');
});

test('X schedule monitor rejects duplicated or appended title content', () => {
  const result = assessXScheduledEntry(
    { textPreview: '스페인 아르헨티나\n월드컵 결승전' },
    { text: '2026년 7월 21일 (화) 오전 12:35에 전송 예정\n스페인 아르헨티나\n월드컵 결승전\n스페인 아르헨티나\n월드컵 결승전\n0:30' },
  );

  assert.equal(result.status, 'title_mismatch');
  assert.equal(result.titlePresent, true);
});

test('X schedule monitor distinguishes a media-only row from a mismatched title', () => {
  const mediaOnly = assessXScheduledEntry(
    { textPreview: '예약 제목 테스트' },
    { text: '2026년 7월 11일 (토) 오전 8:00에 전송 예정\n0:08' },
  );
  const mismatch = assessXScheduledEntry(
    { textPreview: '예약 제목 테스트' },
    { text: '2026년 7월 11일 (토) 오전 8:00에 전송 예정\n사용자가 직접 바꾼 제목' },
  );

  assert.equal(mediaOnly.status, 'title_missing');
  assert.equal(mediaOnly.blankTitle, true);
  assert.equal(mismatch.status, 'title_mismatch');
  assert.equal(mismatch.blankTitle, false);
});

test('X schedule monitor accepts a true media-only reservation and rejects an injected attribution title', () => {
  const mediaOnly = assessXScheduledEntry(
    { textPreview: '', mediaCount: 1 },
    { text: '2026년 7월 11일 (토) 오후 8:00에 전송 예정\n0:08' },
  );
  const polluted = assessXScheduledEntry(
    { textPreview: '', mediaCount: 1 },
    { text: '2026년 7월 11일 (토) 오후 8:00에 전송 예정\nmingliu0107\n0:08' },
  );

  assert.equal(mediaOnly.status, 'ok');
  assert.equal(mediaOnly.expectsMediaOnly, true);
  assert.equal(polluted.status, 'title_mismatch');
});

test('X schedule monitor auto-recovers only persistent future missing slots', () => {
  const now = Date.parse('2026-07-11T00:00:00.000Z');
  const missing = {
    type: 'missing',
    persistent: true,
    scheduledAt: '2026-07-11T00:30:00.000Z',
  };

  assert.equal(shouldAutoRecoverXScheduledAnomaly(missing, 14, 15, now), true);
  assert.equal(shouldAutoRecoverXScheduledAnomaly({ ...missing, persistent: false }, 14, 15, now), false);
  assert.equal(shouldAutoRecoverXScheduledAnomaly(missing, 15, 15, now), false);
  assert.equal(shouldAutoRecoverXScheduledAnomaly({ ...missing, scheduledAt: '2026-07-11T00:04:00.000Z' }, 14, 15, now), false);
});

test('X text truncation respects weighted length for long Korean Threads posts', () => {
  const text = "1. 일본의 인디 개발팀이 만든 게임 ’메챠카멜레온(meccha chameleon)‘이 스팀에서 1,500만장의 판매고를 올림\n"
    + "2. 스팀에서 게임이 한화 6,550원에 팔리고 있어 총 982억의 매출을 기록했을 것으로 추정됨\n"
    + "3. 여기서 스팀 수수료를 30%가량 제외하더라도 688억원의 수익을 거둔셈\n"
    + "4. 흥미로운 점은 메챠카멜레온을 단 2명이 언리얼엔진을 활용해 2개월만에 만들었다는 점\n"
    + "5. 게임은 캐릭터에 색을 칠하고 배경을 탐험하는 방식임";
  const truncated = truncateXText(text);

  assert.ok(xWeightedLength(text) > 280);
  assert.ok(xWeightedLength(truncated) <= 270);
  assert.ok(truncated.endsWith('…'));
  assert.match(truncated, /^1\. 일본의 인디 개발팀/);
});

// Regression: X auto-schedule accepted a media-only post after losing the title.
// Found by /qa on 2026-07-10.
// Report: .gstack/qa-reports/qa-report-localhost-2026-07-10.md
for (const { name, expected, actual, normalized } of [
  {
    name: 'Korean title with repeated whitespace',
    expected: '예약 제목 테스트',
    actual: '  예약   제목\n테스트  ',
    normalized: '예약 제목 테스트',
  },
  {
    name: 'English title with line breaks',
    expected: 'Scheduled post title',
    actual: 'Scheduled\npost   title',
    normalized: 'Scheduled post title',
  },
  {
    name: 'short Korean title without spaces',
    expected: '제목확인',
    actual: '제목확인',
    normalized: '제목확인',
  },
]) {
  test(`X compose verification accepts normalized text: ${name}`, async () => {
    const page = {
      eval: async () => ({ found: true, text: actual }),
    };

    const result = await verifyComposerText(page, expected, 'before_schedule_submit', () => {});

    assert.deepEqual(result, { ok: true, actual: normalized });
  });
}

for (const { name, found, actual } of [
  { name: 'media-only compose', found: true, actual: '' },
  { name: 'missing compose editor', found: false, actual: '' },
  { name: 'different title', found: true, actual: '전혀 다른 제목' },
]) {
  test(`X compose verification blocks schedule submit: ${name}`, async () => {
    const page = {
      eval: async () => ({ found, text: actual }),
    };

    await assert.rejects(
      verifyComposerText(page, '예약 제목 테스트', 'before_schedule_submit', () => {}),
      /X 작성창 텍스트 입력 검증 실패\(before_schedule_submit\)/,
    );
  });
}

// Regression: after selecting X schedule time, the composer text could be
// reported as empty and leave the discovery row failed_schedule.
// Found by x-5 monitor on 2026-07-10 for @tuzagaboneup/DajrRo4E_3m.
test('X compose verification checks visible candidates after schedule UI changes', async () => {
  const expected = '주식으로 우울할 땐 홀란을 보자 ⚽️🧔🏼‍♀️ 홀란 재밌는 거 모음';
  const page = {
    eval: async () => ({
      found: true,
      text: '',
      candidates: [
        { visible: false, text: '' },
        { visible: true, text: '주식으로 우울할 땐 홀란을 보자\n⚽️🧔🏼‍♀️\n홀란 재밌는 거 모음' },
      ],
    }),
  };

  const result = await verifyComposerText(page, expected, 'after_schedule_set', () => {});

  assert.equal(result.ok, true);
  assert.equal(result.actual, expected);
});

test('X compose verification rejects text that exists only in an inactive background composer', async () => {
  const page = {
    eval: async () => ({
      found: true,
      text: '',
      candidates: [
        { visible: true, active: true, text: '' },
        { visible: true, active: false, text: '예약 제목 테스트' },
      ],
    }),
  };

  await assert.rejects(
    verifyComposerText(page, '예약 제목 테스트', 'before_schedule_submit', () => {}),
    /X 작성창 텍스트 입력 검증 실패/,
  );
});

test('X compose text is repaired when schedule confirmation clears the title', async () => {
  const expected = '주식으로 우울할 땐 홀란을 보자 ⚽️🧔🏼‍♀️ 홀란 재밌는 거 모음';
  let composerText = '';
  const events = [];
  const page = {
    eval: async (script) => {
      if (script.includes('document.querySelectorAll')) {
        return {
          found: true,
          text: composerText,
          candidates: [{ visible: true, text: composerText }],
        };
      }
      return true;
    },
    send: async (method, payload) => {
      if (method === 'Input.insertText') composerText = payload.text;
    },
  };

  const result = await ensureComposerText(page, expected, 'after_schedule_set', (event, data) => {
    events.push({ event, data });
  });

  assert.equal(result.ok, true);
  assert.equal(result.actual, expected);
  assert.equal(composerText, expected);
  assert.ok(events.some((entry) => entry.event === 'x_compose_text_verified' && entry.data.stage === 'after_schedule_set'));
});

// Regression: a duplicate auto-schedule retry left a failure on a successful row.
// Found by /qa on 2026-07-10.
// Report: .gstack/qa-reports/qa-report-localhost-2026-07-10.md
test('duplicate auto-schedule retries do not overwrite successful schedule state', () => {
  const duplicate = new DuplicateMirrorError('이미 X에 게시 또는 예약된 Threads URL입니다.');

  assert.equal(shouldMarkDiscoveryScheduleFailed(duplicate), false);
  assert.equal(shouldMarkDiscoveryScheduleFailed(new Error('X 예약 버튼을 찾지 못했습니다.')), true);
});

test('startup recovery accepts only incomplete placeholders from the last 24 hours', () => {
  const now = Date.parse('2026-07-10T02:00:00.000Z');
  const row = {
    status: 'review',
    textPreview: '수집 중',
    mediaCount: 0,
    discoveredAt: '2026-07-09 02:00:01',
    criteria: JSON.stringify({ pendingDetailExtract: true, source: 'android_share_auto_schedule' }),
  };

  assert.equal(shouldRecoverDiscoveryPlaceholder(row, now), true);
  assert.equal(shouldRecoverDiscoveryPlaceholder({ ...row, discoveredAt: '2026-07-09 01:59:59' }, now), false);
});

test('startup recovery rejects rows that are no longer incomplete placeholders', () => {
  const now = Date.parse('2026-07-10T02:00:00.000Z');
  const row = {
    status: 'review',
    textPreview: '수집 중',
    mediaCount: 0,
    discoveredAt: '2026-07-10 01:30:00',
    criteria: JSON.stringify({ pendingDetailExtract: true, source: 'android_share_auto_schedule' }),
  };

  assert.equal(shouldRecoverDiscoveryPlaceholder({ ...row, status: 'scheduled' }, now), false);
  assert.equal(shouldRecoverDiscoveryPlaceholder({ ...row, textPreview: '(본문 없음)' }, now), false);
  assert.equal(shouldRecoverDiscoveryPlaceholder({ ...row, mediaCount: 1 }, now), false);
  assert.equal(shouldRecoverDiscoveryPlaceholder({ ...row, criteria: '{}' }, now), false);
});

test('startup recovery resumes scheduling only for auto-schedule sources', () => {
  assert.equal(isDiscoveryAutoScheduleSource('android_share_auto_schedule'), true);
  assert.equal(isDiscoveryAutoScheduleSource('auto-schedule-async'), true);
  assert.equal(isDiscoveryAutoScheduleSource('android_share'), false);
  assert.equal(isDiscoveryAutoScheduleSource('manual'), false);
});

test('schedule recovery retries stale pre-submit rows but reconciles post-submit uncertainty', () => {
  const now = Date.parse('2026-07-25T12:00:00.000Z');
  const stale = {
    status: 'scheduling',
    attempts: 0,
    discoveredAt: '2026-07-25 11:30:00',
  };

  assert.deepEqual(
    discoveryScheduleRetryDecision({ ...stale, slotState: 'reserved' }, now).retry,
    true,
  );
  assert.equal(
    discoveryScheduleRetryDecision({ ...stale, slotState: 'submitting' }, now).reason,
    'submission_reconciliation_required',
  );
});

test('schedule recovery waits out rate limits and never retries hard constraints', () => {
  const now = Date.parse('2026-07-25T12:00:00.000Z');
  const base = {
    status: 'failed_schedule',
    attempts: 1,
    discoveredAt: '2026-07-25 11:50:00',
  };

  assert.equal(
    discoveryScheduleRetryDecision({ ...base, lastError: 'X schedule 사용량 제한 HTTP 429 code 1003' }, now).reason,
    'rate_limit_cooldown',
  );
  assert.equal(
    discoveryScheduleRetryDecision({
      ...base,
      discoveredAt: '2026-07-25 11:20:00',
      lastError: 'X schedule 사용량 제한 HTTP 429 code 1003',
    }, now).retry,
    true,
  );
  assert.equal(
    discoveryScheduleRetryDecision({ ...base, lastError: '필수 X 계정 확인 실패' }, now).reason,
    'account_constraint',
  );
  assert.equal(
    discoveryScheduleRetryDecision({ ...base, attempts: 3, lastError: 'X 작성창 로딩 실패' }, now).reason,
    'attempt_limit',
  );
});

test('auto-schedule slots are spaced 40 minutes after the latest known future slot', () => {
  assert.equal(AUTO_SCHEDULE_INTERVAL_MS, 40 * 60 * 1000);
  const latest = Date.parse('2026-08-29T10:00:00.000Z');
  const now = Date.parse('2026-08-29T09:00:00.000Z');
  assert.equal(autoScheduleOffsetFromLatest(latest, now), Date.parse('2026-08-29T10:40:00.000Z'));
  assert.equal(autoScheduleOffsetFromLatest(0, latest), Date.parse('2026-08-29T10:40:00.000Z'));
  const source = fs.readFileSync(path.join(__dirname, '..', 'mirror_server.js'), 'utf8');
  const block = source.slice(
    source.indexOf('function nextAutoScheduleCandidate'),
    source.indexOf('async function reserveNextAutoScheduleTime'),
  );
  assert.match(block, /autoScheduleOffsetFromLatest\(latestMs, nowMs\)/);
  assert.match(block, /applyAutoScheduleRandomMinute/);
  assert.doesNotMatch(block, /30 \* 60 \* 1000/);
});

test('auto-schedule minutes are random 5-minute steps and never on the hour', () => {
  assert.equal(AUTO_SCHEDULE_MINUTE_STEP, 5);
  assert.deepEqual(autoScheduleRandomMinutes(), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
  assert.equal(pickAutoScheduleMinute(() => 0), 5);
  assert.equal(pickAutoScheduleMinute(() => 0.999), 55);
  const earliest = Date.parse('2026-08-29T11:00:00.000Z');
  const with25 = applyAutoScheduleRandomMinute(earliest, { minute: 25 });
  assert.equal(with25.toISOString(), '2026-08-29T11:25:00.000Z');
  assert.equal(with25.getMinutes() % 5, 0);
  assert.notEqual(with25.getMinutes(), 0);
  const afterForty = applyAutoScheduleRandomMinute(Date.parse('2026-08-29T11:40:00.000Z'), { minute: 15 });
  assert.ok(afterForty.getTime() >= Date.parse('2026-08-29T11:40:00.000Z'));
  assert.equal(afterForty.getMinutes(), 15);
  assert.equal(afterForty.toISOString(), '2026-08-29T12:15:00.000Z');
  for (let i = 0; i < 20; i += 1) {
    const picked = applyAutoScheduleRandomMinute(earliest, { random: () => (i / 20) });
    assert.equal(picked.getMinutes() % 5, 0);
    assert.notEqual(picked.getMinutes(), 0);
    assert.ok(picked.getTime() >= earliest);
  }
});

test('legacy and current dashboard auto-schedule requests both use the queue path', () => {
  assert.equal(discoveryAutoScheduleRequestMode('POST', '/api/discovery/auto-schedule'), 'legacy');
  assert.equal(discoveryAutoScheduleRequestMode('POST', '/api/discovery/auto-schedule-async'), 'async');
  assert.equal(discoveryAutoScheduleRequestMode('GET', '/api/discovery/auto-schedule'), null);
  assert.equal(discoveryAutoScheduleRequestMode('POST', '/api/discovery/schedule'), null);
});

test('X schedule monitor uses the dedicated headless X browser', () => {
  const config = xScheduleMonitorBrowserConfig();
  assert.equal(config.chromePort, 9236);
  assert.equal(config.headless, true);
  assert.match(config.profileDir, /terafabx-comment-x$/);
});
