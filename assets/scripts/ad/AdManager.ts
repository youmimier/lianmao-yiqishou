/**
 * 广告层(首版只做激励视频)。
 *
 * 设计约束来自 docs/requests/D-to-C-01-广告层与失败流程.md:
 * 1. 没有 adUnitId 时必须"空转":返回广告不可用,不报错、不崩、不卡住。
 * 2. 奖励**只能**在 onClose 里 res.isEnded === true 时下发;
 *    中途关闭不发奖,点了按钮不发奖,show() 成功也不发奖。
 * 3. AdManager 不碰游戏状态,只把"看完广告了"通过回调交出去。
 * 4. show 失败时自动 load 再重试一次,再失败就放弃并回调失败原因。
 * 5. 不做 Banner、不做插屏、不做开局/切关自动弹广告。
 *
 * 微信官方文档:
 * https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ad/rewarded-video-ad.html
 */

/**
 * 广告配置。
 * 上线并开通流量主之后,把激励视频的 adUnitId 填到 rewardedVideoUnitId 里即可,
 * 界面代码一行都不用改。留空 = 全局没有广告,一切走"不可用"分支。
 */
export const AD_CONFIG = {
  /** 激励视频广告位 id;留空表示未开通 */
  rewardedVideoUnitId: '',
};

/** 广告不可用 / 播失败的原因,界面据此决定提示什么 */
export type AdFailReason =
  /** 没配 adUnitId(开发期、或还没开通流量主) */
  | 'no-ad-unit'
  /** 当前环境没有微信广告能力(浏览器预览、编辑器预览) */
  | 'not-supported'
  /** 广告拉取失败(没库存、网络问题等) */
  | 'load-failed'
  /** 拉起播放失败,且已经 load 重试过一次 */
  | 'show-failed'
  /** 玩家看到一半关掉了,不发奖 */
  | 'closed-early';

/** 微信侧用到的最小接口,避免为了几个函数引入微信类型定义 */
export interface WxRewardedVideoAd {
  show(): Promise<void> | void;
  load(): Promise<void> | void;
  onClose(cb: (res?: { isEnded?: boolean } | boolean) => void): void;
  onError(cb: (err: unknown) => void): void;
}

export interface WxAdEnv {
  createRewardedVideoAd?: (opts: { adUnitId: string; disableFallbackSharePage?: boolean }) => WxRewardedVideoAd;
}

/** 判断是否在微信小游戏环境:只看有没有这个函数,不猜 UA */
function wxApi(): WxAdEnv | null {
  const g = globalThis as unknown as { wx?: WxAdEnv };
  const wx = g.wx;
  return wx && typeof wx.createRewardedVideoAd === 'function' ? wx : null;
}

export class AdManagerImpl {
  /** 全局单例:官方文档说明 createRewardedVideoAd 是全局单例,只创建一次 */
  private ad: WxRewardedVideoAd | null = null;
  /** 创建该实例时对应的 adUnitId,若配置变更则重新创建 */
  private adUnitIdUsed = '';
  /** 监听器只绑一次,避免多次调用后 onClose 被重复触发导致重复发奖 */
  private listenersBound = false;
  private rewardCb: (() => void) | null = null;
  private failCb: ((reason: AdFailReason) => void) | null = null;
  /** 是否正处于 show → load → show 的重试链路中:此期间 onError 不得提前清空回调 */
  private attempting = false;
  /** 是否有一次未结算的广告请求,防止连点重复发起覆盖回调 */
  private busy = false;
  /** 可选钩子:广告播前暂停游戏音乐,播完恢复 */
  private onAdStartHook: (() => void) | null = null;
  private onAdEndHook: (() => void) | null = null;

  /** 注册播放前后的音频暂停/恢复钩子 */
  setLifecycleHooks(onStart: () => void, onEnd: () => void): void {
    this.onAdStartHook = onStart;
    this.onAdEndHook = onEnd;
  }

  /** 界面用它决定要不要显示广告按钮。注意:true 只代表"配置了且环境支持",不代表一定有广告库存 */
  isReady(): boolean {
    return !!AD_CONFIG.rewardedVideoUnitId && wxApi() !== null;
  }

  /**
   * 播放一次激励视频。
   * 看完(onClose 且 isEnded 为真)调用 onReward;
   * 任何失败调用 onFail 并带上原因。两者保证只调用其中一个、且只调用一次。
   */
  showRewardedVideo(onReward: () => void, onFail: (reason: AdFailReason) => void): void {
    if (this.busy) {
      onFail('show-failed');
      return;
    }
    if (!AD_CONFIG.rewardedVideoUnitId) {
      // 开发期 / 未开通流量主:直接告诉界面"没有广告",不抛错
      onFail('no-ad-unit');
      return;
    }
    const wx = wxApi();
    if (!wx) {
      onFail('not-supported');
      return;
    }

    this.busy = true;
    this.rewardCb = onReward;
    this.failCb = onFail;

    const ad = this.ensureAd(wx);
    if (!ad) {
      this.finishFail('not-supported');
      return;
    }
    this.bindListeners(ad);
    if (this.onAdStartHook) {
      try {
        this.onAdStartHook();
      } catch (e) {
        // 钩子异常不影响广告链路
      }
    }
    this.attemptShow(ad, false);
  }

  /** 创建一次并复用 */
  private ensureAd(wx: WxAdEnv): WxRewardedVideoAd | null {
    if (this.ad && this.adUnitIdUsed === AD_CONFIG.rewardedVideoUnitId) return this.ad;
    this.ad = null;
    this.listenersBound = false;
    try {
      this.ad = wx.createRewardedVideoAd!({
        adUnitId: AD_CONFIG.rewardedVideoUnitId,
        // 1004 兜底分享页会走 onLoad 而不是 onError,首版直接关掉,避免"分享了却没拿到奖励"
        disableFallbackSharePage: true,
      });
      this.adUnitIdUsed = AD_CONFIG.rewardedVideoUnitId;
    } catch (e) {
      this.ad = null;
      this.adUnitIdUsed = '';
    }
    return this.ad;
  }

  /** 监听只绑一次;发奖判定全部在这里,别处不许发奖 */
  private bindListeners(ad: WxRewardedVideoAd): void {
    if (this.listenersBound) return;
    this.listenersBound = true;

    ad.onClose((res) => {
      // 基础库较低时 onClose 不带参数,官方示例把这种情况当作"看完"
      const ended = res === undefined || res === true || (res as { isEnded?: boolean }).isEnded === true;
      if (ended) this.finishReward();
      else this.finishFail('closed-early');
    });

    ad.onError(() => {
      // 关键修复:首次 show() 失败后会触发 onError,紧接着 attemptShow 会自动 load() 再重试。
      // 如果在 attempting 期间就 finishFail,会把 rewardCb 清空,导致重试播完广告后发不出奖!
      // 所以重试链路由 Promise.catch 负责最终失败,这里只在非重试期间兜底。
      if (this.attempting) return;
      if (this.busy) this.finishFail('load-failed');
    });
  }

  /** 拉起播放;失败时 load 后重试一次,再失败就放弃 */
  private attemptShow(ad: WxRewardedVideoAd, isRetry: boolean): void {
    this.attempting = true;
    let shown: Promise<void> | void;
    try {
      shown = ad.show();
    } catch (e) {
      shown = Promise.reject(e);
    }
    Promise.resolve(shown)
      .then(() => {
        // 已成功拉起播放,接下来等待 onClose 结算
        this.attempting = false;
      })
      .catch(() => {
        if (isRetry) {
          this.attempting = false;
          this.finishFail('show-failed');
          return;
        }
        let loaded: Promise<void> | void;
        try {
          loaded = ad.load();
        } catch (e) {
          this.attempting = false;
          this.finishFail('load-failed');
          return;
        }
        Promise.resolve(loaded)
          .then(() => this.attemptShow(ad, true))
          .catch(() => {
            this.attempting = false;
            this.finishFail('load-failed');
          });
      });
  }

  private notifyEnd(): void {
    if (this.onAdEndHook) {
      try {
        this.onAdEndHook();
      } catch (e) {
        // 忽略
      }
    }
  }

  /** 发奖:清空状态后再调用,保证只发一次 */
  private finishReward(): void {
    const cb = this.rewardCb;
    this.busy = false;
    this.attempting = false;
    this.rewardCb = null;
    this.failCb = null;
    this.notifyEnd();
    if (cb) cb();
  }

  /** 失败:同样只回调一次。onClose 中途关闭也算失败,但界面要安静处理,不要跳指责性提示 */
  private finishFail(reason: AdFailReason): void {
    const cb = this.failCb;
    this.busy = false;
    this.attempting = false;
    this.rewardCb = null;
    this.failCb = null;
    this.notifyEnd();
    if (cb) cb(reason);
  }
}

/** 全局唯一的广告入口 */
export const AdManager = new AdManagerImpl();
