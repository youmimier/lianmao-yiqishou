// 微信平台适配、广告重试竞态、合规配置与音效资源测试
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_CONFIG } from '../assets/scripts/config/GameConfig';
import { AD_CONFIG, AdManagerImpl } from '../assets/scripts/ad/AdManager';
import type { WxRewardedVideoAd } from '../assets/scripts/ad/AdManager';
import {
  bindLifecycle,
  copyText,
  getSafeBottomInset,
  getSafeTopInset,
  initPassiveShare,
  isWeChatEnv,
  openPrivacyContract,
  vibrateLight,
} from '../assets/scripts/platform/WeChatPlatform';

const AUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'audio');

function withMockWx<T>(mockWx: unknown, fn: () => T): T {
  const g = globalThis as unknown as { wx?: unknown };
  const prev = g.wx;
  g.wx = mockWx;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete g.wx;
    else g.wx = prev;
  }
}

test('合规配置:包含《健康游戏忠告》官方全文且关闭发布危险开关', () => {
  const expected = [
    '抵制不良游戏，拒绝盗版游戏。',
    '注意自我保护，谨防受骗上当。',
    '适度游戏益脑，沉迷游戏伤身。',
    '合理安排时间，享受健康生活。',
  ];
  for (const line of expected) {
    assert.ok(GAME_CONFIG.healthNotice.includes(line), '缺少健康游戏忠告句:' + line);
  }
  assert.equal(GAME_CONFIG.devGrantWithoutAd, false, '上线配置 devGrantWithoutAd 必须为 false');
  assert.equal(GAME_CONFIG.devProfile, false, '上线配置 devProfile 必须为 false');
  assert.equal(GAME_CONFIG.gameName, '快把猫收进箱子');
});

test('微信安全区:能按胶囊底部算出顶部留白,非微信环境安全降级', () => {
  assert.equal(isWeChatEnv(), false);
  assert.equal(getSafeTopInset(720, 1280), 24);
  assert.equal(getSafeBottomInset(720, 1280), 0);

  withMockWx(
    {
      getWindowInfo: () => ({
        windowWidth: 393,
        windowHeight: 852,
        statusBarHeight: 59,
        safeArea: { top: 59, bottom: 818, left: 0, right: 393 },
      }),
      getMenuButtonBoundingClientRect: () => ({ top: 54, bottom: 86, left: 296, right: 383, width: 87, height: 32 }),
    },
    () => {
      assert.equal(isWeChatEnv(), true);
      const topInset = getSafeTopInset(720, 1560);
      // (86 + 6) * (720 / 393) ≈ 169
      assert.ok(topInset >= 160 && topInset <= 180, '顶部安全区计算异常:' + topInset);
      const botInset = getSafeBottomInset(720, 1560);
      // (852 - 818) * (720 / 393) ≈ 63
      assert.ok(botInset >= 55 && botInset <= 70, '底部安全区计算异常:' + botInset);
    },
  );
});

test('微信平台能力:隐私协议/剪贴板/震动/分享/生命周期在有无 wx 时都不崩', () => {
  let privacyResult = true;
  assert.equal(openPrivacyContract((ok) => { privacyResult = ok; }), false);
  assert.equal(privacyResult, false);
  vibrateLight(true, 'light');
  initPassiveShare('test');
  bindLifecycle(() => {}, () => {});

  let copied = '';
  let vibrated = '';
  let shared = false;
  let hidden = false;
  withMockWx(
    {
      openPrivacyContract: (opts?: { success?: () => void }) => opts?.success?.(),
      setClipboardData: (opts: { data: string; success?: () => void }) => {
        copied = opts.data;
        opts.success?.();
      },
      vibrateShort: (opts: { type?: string }) => { vibrated = opts.type || ''; },
      showShareMenu: () => { shared = true; },
      onShareAppMessage: () => {},
      onHide: (cb: () => void) => cb(),
      onShow: () => {},
    },
    () => {
      let okPrivacy = false;
      assert.equal(openPrivacyContract((ok) => { okPrivacy = ok; }), true);
      assert.equal(okPrivacy, true);

      let okCopy = false;
      copyText('hello@example.com', (ok) => { okCopy = ok; });
      assert.equal(okCopy, true);
      assert.equal(copied, 'hello@example.com');

      vibrateLight(false, 'medium');
      assert.equal(vibrated, '');
      vibrateLight(true, 'medium');
      assert.equal(vibrated, 'medium');

      initPassiveShare('连猫一起收');
      assert.equal(shared, true);

      bindLifecycle(() => { hidden = true; }, () => {});
      assert.equal(hidden, true);
    },
  );
});

test('广告层:首次 show 失败并触发 onError 后 load 重试成功,看完仍必须发奖', async () => {
  const prevId = AD_CONFIG.rewardedVideoUnitId;
  AD_CONFIG.rewardedVideoUnitId = 'adunit-test-123';
  const mgr = new AdManagerImpl();

  let closeCb: ((res?: { isEnded?: boolean } | boolean) => void) | null = null;
  let errCb: ((err: unknown) => void) | null = null;
  let showCalls = 0;
  let loadCalls = 0;
  let audioPaused = 0;
  let audioResumed = 0;

  mgr.setLifecycleHooks(
    () => { audioPaused += 1; },
    () => { audioResumed += 1; },
  );

  const mockAd: WxRewardedVideoAd = {
    show() {
      showCalls += 1;
      if (showCalls === 1) {
        // 模拟微信真机行为:首次 show 失败同时触发 onError
        if (errCb) errCb({ errCode: 1004 });
        return Promise.reject(new Error('not loaded'));
      }
      return Promise.resolve();
    },
    load() {
      loadCalls += 1;
      return Promise.resolve();
    },
    onClose(cb) { closeCb = cb; },
    onError(cb) { errCb = cb; },
  };

  try {
    let rewarded = 0;
    let failed: string[] = [];

    withMockWx({ createRewardedVideoAd: () => mockAd }, () => {
      mgr.showRewardedVideo(
        () => { rewarded += 1; },
        (reason) => { failed.push(reason); },
      );
      // 播放中连点第二次应直接拒绝,不能覆盖原回调
      mgr.showRewardedVideo(
        () => { rewarded += 100; },
        (reason) => { failed.push('dup:' + reason); },
      );
    });

    // 等待 show -> load -> retry show 微任务链路完成
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(showCalls, 2, '应该自动 load 后重试 show');
    assert.equal(loadCalls, 1);
    assert.equal(audioPaused, 1);

    // 玩家看完激励视频
    assert.ok(closeCb, '应已绑定 onClose');
    closeCb!({ isEnded: true });

    assert.equal(rewarded, 1, '重试播完后必须准确发放一次奖励');
    assert.deepEqual(failed, ['dup:show-failed'], '原请求不应被 onError 提前判负');
    assert.equal(audioResumed, 1, '广告关闭后必须恢复游戏音频');
  } finally {
    AD_CONFIG.rewardedVideoUnitId = prevId;
  }
});

test('广告层:中途关闭不发奖,未配置 adUnitId 安静返回 no-ad-unit', async () => {
  const prevId = AD_CONFIG.rewardedVideoUnitId;
  const mgr = new AdManagerImpl();

  AD_CONFIG.rewardedVideoUnitId = '';
  let reason0 = '';
  mgr.showRewardedVideo(() => assert.fail('不应发奖'), (r) => { reason0 = r; });
  assert.equal(reason0, 'no-ad-unit');

  AD_CONFIG.rewardedVideoUnitId = 'adunit-test-456';
  let closeCb: ((res?: { isEnded?: boolean } | boolean) => void) | null = null;
  const mockAd: WxRewardedVideoAd = {
    show: () => Promise.resolve(),
    load: () => Promise.resolve(),
    onClose: (cb) => { closeCb = cb; },
    onError: () => {},
  };

  try {
    let rewarded = 0;
    let reason = '';
    withMockWx({ createRewardedVideoAd: () => mockAd }, () => {
      mgr.showRewardedVideo(
        () => { rewarded += 1; },
        (r) => { reason = r; },
      );
    });
    await new Promise((r) => setTimeout(r, 10));
    closeCb!({ isEnded: false });
    assert.equal(rewarded, 0);
    assert.equal(reason, 'closed-early');
  } finally {
    AD_CONFIG.rewardedVideoUnitId = prevId;
  }
});

test('音效资源:9 个核心音效齐全、格式合法且总体积控制在 150KB 内', () => {
  const expected = ['tap.wav', 'pick.wav', 'drop.wav', 'binfull.wav', 'combo.wav', 'pet.wav', 'win.wav', 'fail.wav', 'cat.wav'];
  let totalBytes = 0;
  for (const name of expected) {
    const p = join(AUDIO_DIR, name);
    assert.ok(existsSync(p), '缺少音效文件:' + name);
    const buf = readFileSync(p);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', name + ' 不是合法 WAV 文件');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', name + ' 缺少 WAVE 头');
    totalBytes += statSync(p).size;
  }
  assert.ok(totalBytes < 150 * 1024, '音效总体积偏大:' + totalBytes);
});
