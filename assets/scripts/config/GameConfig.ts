/**
 * 游戏全局与微信小游戏上架配置（唯一配置入口）。
 *
 * 上线前只需要核对这一份文件，不用去 UI 代码里到处翻找常量：
 * 1. 把 copyrightHolder / contactEmail / filingNumber 改成真实信息；
 * 2. 开通流量主后，在 AdManager.ts 的 AD_CONFIG.rewardedVideoUnitId 填入真实广告位；
 * 3. 确认 devGrantWithoutAd 与 devProfile 均为 false。
 */
export const GAME_CONFIG = {
  /** 游戏名称（须与微信小游戏后台、备案完全一致） */
  gameName: '快把猫收进箱子',

  /** 当前显示版本号（设置页展示） */
  version: '1.0.0',

  /** 适龄提示等级（与后台保持一致） */
  ageRating: '8+',

  /**
   * 信息标识页字段（运营规范 3.2.6）。
   * 著作权人须与微信小游戏企业主体名称完全一致；备案号拿到后填入；无版号 IAA 字段按平台客服答复填写。
   */
  copyrightHolder: '深圳泰裤辣网络科技有限公司',
  filingNumber: '备案办理中',
  publishInfo: '纯单机休闲小游戏（无内购）',

  /** 开发者联系邮箱（运营规范 2.1.1，设置页展示并支持一键复制） */
  contactEmail: '1440879382@qq.com',

  /**
   * 《健康游戏忠告》官方原文（运营规范 3.2.6，冷启动首屏全文展示，不得删改）。
   */
  healthNotice:
    '抵制不良游戏，拒绝盗版游戏。\n注意自我保护，谨防受骗上当。\n适度游戏益脑，沉迷游戏伤身。\n合理安排时间，享受健康生活。',

  /** 冷启动健康游戏忠告自动停留最短时间（秒） */
  splashAutoSeconds: 2.6,

  /**
   * 选关页是否允许直接体验全部关卡：
   * - false：正常通关解锁（完成第 N 关解锁第 N+1 关，正式上架推荐）；
   * - true ：所有关卡均可直接点进（开发/试玩调试用）。
   */
  unlockAllLevels: false,

  /**
   * ⚠️ 上线必须为 false ⚠️
   * 广告位为空时是否直接白送 +1 暂存槽奖励（仅开发联调链路时临时改 true）。
   */
  devGrantWithoutAd: false,

  /**
   * ⚠️ 上线必须为 false ⚠️
   * 是否在控制台打印超帧重画耗时日志。
   */
  devProfile: false,
};
