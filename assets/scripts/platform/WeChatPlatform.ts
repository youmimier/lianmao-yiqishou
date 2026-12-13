/**
 * 微信小游戏平台能力封装层（纯安全能力，绝不调用任何用户个人信息接口）。
 *
 * 隐私红线（见 docs/wechat/05-隐私与审核.md）：
 * - 严禁调用 wx.getUserInfo / wx.getUserProfile / wx.getLocation / wx.getFriendCloudStorage 等接口，
 *   以保持后台“承诺未处理用户任何信息”的合规前提。
 * - 所有 wx.* 调用均做能力探测与 try/catch 兜底，在浏览器、编辑器、Node 测试环境中安静降级不报错。
 */

interface WxRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

interface WxWindowInfo {
  windowWidth: number;
  windowHeight: number;
  safeArea?: { top: number; bottom: number; left: number; right: number };
  statusBarHeight?: number;
}

export interface WxPlatformApi {
  getMenuButtonBoundingClientRect?: () => WxRect;
  getWindowInfo?: () => WxWindowInfo;
  getSystemInfoSync?: () => WxWindowInfo;
  openPrivacyContract?: (opts?: { success?: () => void; fail?: (err: unknown) => void }) => void;
  setClipboardData?: (opts: { data: string; success?: () => void; fail?: (err: unknown) => void }) => void;
  vibrateShort?: (opts: { type?: 'heavy' | 'medium' | 'light' }) => void;
  showShareMenu?: (opts: { withShareTicket?: boolean; menus?: string[] }) => void;
  onShareAppMessage?: (cb: () => { title: string; imageUrl?: string }) => void;
  onHide?: (cb: () => void) => void;
  onShow?: (cb: () => void) => void;
}

function getWx(): WxPlatformApi | null {
  const g = globalThis as unknown as { wx?: WxPlatformApi };
  return g && g.wx ? g.wx : null;
}

/** 是否运行在微信小游戏环境中 */
export function isWeChatEnv(): boolean {
  const wx = getWx();
  return !!(wx && (typeof wx.getMenuButtonBoundingClientRect === 'function' || typeof wx.getSystemInfoSync === 'function'));
}

/**
 * 计算设计坐标系下的“顶部安全下沿偏移量”（从屏幕最顶边往下预留多少设计像素）。
 * 目的：避开刘海屏状态栏与微信右上角胶囊按钮，防止顶栏按钮被胶囊挡住导致提审被拒。
 *
 * @param visibleW 当前可视宽度（设计坐标系，通常 720）
 * @param visibleH 当前可视高度（设计坐标系，16:9 为 1280，20:9 约为 1600）
 */
export function getSafeTopInset(visibleW: number, visibleH: number): number {
  const wx = getWx();
  if (!wx) return 24;
  try {
    const info =
      typeof wx.getWindowInfo === 'function'
        ? wx.getWindowInfo()
        : typeof wx.getSystemInfoSync === 'function'
          ? wx.getSystemInfoSync()
          : null;
    const winW = info && info.windowWidth > 0 ? info.windowWidth : 0;
    const winH = info && info.windowHeight > 0 ? info.windowHeight : 0;
    if (winW <= 0 || winH <= 0) return 44;

    const scale = visibleW / winW;
    let topPx = info && info.statusBarHeight ? info.statusBarHeight : 20;
    if (info && info.safeArea && info.safeArea.top > topPx) {
      topPx = info.safeArea.top;
    }
    if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
      const rect = wx.getMenuButtonBoundingClientRect();
      if (rect && Number.isFinite(rect.bottom) && rect.bottom > topPx) {
        // 胶囊底部再留 6px 呼吸距离
        topPx = rect.bottom + 6;
      }
    }
    const designInset = Math.ceil(topPx * scale);
    // 防止异常设备返回极端值把界面挤没
    return Math.max(24, Math.min(Math.floor(visibleH * 0.16), designInset));
  } catch (e) {
    return 44;
  }
}

/**
 * 计算设计坐标系下的“底部安全上移量”（避开 iPhone 底部 Home 指示条）。
 */
export function getSafeBottomInset(visibleW: number, visibleH: number): number {
  const wx = getWx();
  if (!wx) return 0;
  try {
    const info =
      typeof wx.getWindowInfo === 'function'
        ? wx.getWindowInfo()
        : typeof wx.getSystemInfoSync === 'function'
          ? wx.getSystemInfoSync()
          : null;
    if (!info || !info.safeArea || !(info.windowHeight > 0) || !(info.windowWidth > 0)) return 0;
    const bottomGap = Math.max(0, info.windowHeight - info.safeArea.bottom);
    const scale = visibleW / info.windowWidth;
    return Math.min(Math.floor(visibleH * 0.08), Math.ceil(bottomGap * scale));
  } catch (e) {
    return 0;
  }
}

/**
 * 打开微信平台托管的《用户隐私保护指引》（D-to-C-02 要求）。
 * 返回是否成功发起调用（非微信环境返回 false，由调用方给出温和提示）。
 */
export function openPrivacyContract(onResult?: (ok: boolean) => void): boolean {
  const wx = getWx();
  if (!wx || typeof wx.openPrivacyContract !== 'function') {
    if (onResult) onResult(false);
    return false;
  }
  try {
    wx.openPrivacyContract({
      success: () => {
        if (onResult) onResult(true);
      },
      fail: () => {
        if (onResult) onResult(false);
      },
    });
    return true;
  } catch (e) {
    if (onResult) onResult(false);
    return false;
  }
}

/**
 * 复制文本到剪贴板（用于设置页“联系开发者邮箱”一键复制）。
 * 优先走 wx.setClipboardData，浏览器预览退回 navigator.clipboard。
 */
export function copyText(text: string, onDone?: (ok: boolean) => void): void {
  const wx = getWx();
  if (wx && typeof wx.setClipboardData === 'function') {
    try {
      wx.setClipboardData({
        data: text,
        success: () => {
          if (onDone) onDone(true);
        },
        fail: () => {
          if (onDone) onDone(false);
        },
      });
      return;
    } catch (e) {
      if (onDone) onDone(false);
      return;
    }
  }
  const nav = (globalThis as unknown as { navigator?: { clipboard?: { writeText?: (s: string) => Promise<void> } } }).navigator;
  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    nav.clipboard
      .writeText(text)
      .then(() => {
        if (onDone) onDone(true);
      })
      .catch(() => {
        if (onDone) onDone(false);
      });
    return;
  }
  if (onDone) onDone(false);
}

/**
 * 轻震动反馈（提升手机端收纳手感，受用户设置控制）。
 * 浏览器/不支持设备静默忽略，绝不抛错。
 */
export function vibrateLight(enabled: boolean, kind: 'light' | 'medium' = 'light'): void {
  if (!enabled) return;
  const wx = getWx();
  if (!wx || typeof wx.vibrateShort !== 'function') return;
  try {
    wx.vibrateShort({ type: kind });
  } catch (e) {
    // 忽略低端机不支持
  }
}

/**
 * 初始化微信原生被动分享菜单（右上角“···”里的转发，非诱导分享）。
 */
export function initPassiveShare(title: string): void {
  const wx = getWx();
  if (!wx) return;
  try {
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    }
    if (typeof wx.onShareAppMessage === 'function') {
      wx.onShareAppMessage(() => ({ title }));
    }
  } catch (e) {
    // 忽略非支持环境
  }
}

/**
 * 注册切后台 / 回前台监听（微信小游戏里切回聊天再回来时，暂停猫咪并恢复音频）。
 */
export function bindLifecycle(onHide: () => void, onShow: () => void): void {
  const wx = getWx();
  if (!wx) return;
  try {
    if (typeof wx.onHide === 'function') wx.onHide(onHide);
    if (typeof wx.onShow === 'function') wx.onShow(onShow);
  } catch (e) {
    // 忽略
  }
}
