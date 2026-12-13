import { AudioClip, AudioSource, Node, resources } from 'cc';
import { SaveManager } from '../save/SaveManager';

/**
 * 音效/音乐管理(单例)。
 *
 * 文件命名规则(对应 assets/resources/audio/):
 *   tap     点击物品 / 按钮
 *   pick    放进暂存槽
 *   drop    收进分类箱
 *   binfull 分类箱装满换新箱（缺失时自动回退 drop）
 *   win     通关 / 获得奖励
 *   fail    失败（缺失时静音）
 *   cat     点猫 / 猫扒东西 / 打架
 *   bgm     背景音乐(可选,不强制放进主包以节省 4MB 空间)
 *
 * 核心约束:
 * 1. 同时最多 MAX_VOICES 路音效 + 同音节流,连点不叠成爆音;
 * 2. 没有音频文件时静默不报错、不重复请求;
 * 3. 开关与音量持久化在 SaveManager 里;
 * 4. 支持切后台 / 播广告时暂停与恢复音乐。
 */

/** 音效名。和 resources/audio 下的文件名一一对应 */
export type SoundName = 'tap' | 'pick' | 'drop' | 'binfull' | 'combo' | 'pet' | 'win' | 'fail' | 'cat';

/** 所有音效名,加载和预检都按这个列表走 */
const SOUND_NAMES: SoundName[] = ['tap', 'pick', 'drop', 'binfull', 'combo', 'pet', 'win', 'fail', 'cat'];

/** 同时最多几路音效。手机小游戏不需要更多,多了只是噪音 */
const MAX_VOICES = 3;

/** 同一音效最短触发间隔(毫秒),防止连点叠出刺耳相位音 */
const SAME_SOUND_COOLDOWN_MS = 40;

/** 音频资源目录(相对 assets/resources) */
const CLIP_DIR = 'audio';

/** 背景音乐的文件名 */
const MUSIC_NAME = 'bgm';

/** 播放器节点常驻在这个名字下,方便在节点树里一眼找到 */
const HOST_NAME = 'audio';

class AudioManagerImpl {
  /** 播放器挂靠的节点(由 GameView 在 start() 里给) */
  private host: Node | null = null;
  /** 专属音频子节点,承载全部 AudioSource,不污染 Canvas 根节点 */
  private audioNode: Node | null = null;
  /** 音效播放源池,长度固定 = MAX_VOICES */
  private voices: AudioSource[] = [];
  /** 按播放次数轮流使用,配合 playing 判断实现"最多 3 路" */
  private nextVoice = 0;
  /** 上次播放某音效的时间戳(ms),用于节流 */
  private lastPlayedAt: { [name: string]: number } = {};
  /**
   * 已经查过的资源:AudioClip = 有;null = 查过了确实没有。
   * 用"键是否存在"区分"没查过"和"查过但空",避免每帧重复 load。
   */
  private clips: { [name: string]: AudioClip | null } = {};
  /** 正在加载的名字,避免同一帧里并发重复加载 */
  private loading: { [name: string]: boolean } = {};
  /** 缺文件的日志只打一次 */
  private missingLogged = false;
  /** 预加载还在等几个文件回来 */
  private preloadLeft = -1;

  /** 背景音乐播放源 */
  private music: AudioSource | null = null;
  private musicTried = false;
  /** 是否因切后台或看广告被外部挂起 */
  private suspended = false;

  /**
   * 挂到界面节点上。GameView.start() 里调一次就够。
   * 重复调用是安全的(第二次直接返回)。
   */
  attach(host: Node): void {
    if (this.host && this.host.isValid && this.audioNode && this.audioNode.isValid) return;
    this.host = host;
    const n = new Node(HOST_NAME);
    n.layer = host.layer;
    host.addChild(n);
    this.audioNode = n;
    this.voices = [];
    for (let i = 0; i < MAX_VOICES; i++) {
      const src = n.addComponent(AudioSource);
      src.playOnAwake = false;
      src.loop = false;
      src.volume = SaveManager.get().volume;
      this.voices.push(src);
    }
  }

  /** 当前音量(0~1),UI 显示用 */
  get volume(): number {
    return SaveManager.get().volume;
  }

  get soundOn(): boolean {
    return SaveManager.get().soundOn;
  }

  get musicOn(): boolean {
    return SaveManager.get().musicOn;
  }

  /** 播一个音效。没文件、关了音效、还没挂节点、或被挂起 —— 全部安静返回 */
  play(name: SoundName): void {
    if (this.suspended) return;
    const data = SaveManager.get();
    if (!data.soundOn || data.volume <= 0) return;
    if (!this.audioNode || !this.audioNode.isValid) return;

    const now = Date.now();
    if (now - (this.lastPlayedAt[name] || 0) < SAME_SOUND_COOLDOWN_MS) return;

    let clip = this.clipOf(name);
    // 扩展音效缺文件时优雅回退
    if (!clip && (name === 'binfull' || name === 'combo')) clip = this.clipOf('drop');
    if (!clip && name === 'pet') clip = this.clipOf('cat');
    if (!clip) return;

    const src = this.takeVoice();
    if (!src) return;
    this.lastPlayedAt[name] = now;
    // 修复:用 clip + play() 替代 playOneShot(clip, vol),避免 volume 被二次相乘且让 src.playing / src.stop() 真正生效
    src.stop();
    src.clip = clip;
    src.volume = data.volume;
    src.play();
  }

  /**
   * 取一个空闲播放源。全都在响时返回 null —— 宁可少一声,也不让连点把声音叠成一团。
   */
  private takeVoice(): AudioSource | null {
    if (this.voices.length === 0) return null;
    for (let i = 0; i < this.voices.length; i++) {
      const k = (this.nextVoice + i) % this.voices.length;
      const src = this.voices[k];
      if (src && src.isValid && !src.playing) {
        this.nextVoice = (k + 1) % this.voices.length;
        return src;
      }
    }
    return null;
  }

  /** 懒加载某个音效:查过就记下来,没有就永远返回 null,不再重复请求 */
  private clipOf(name: SoundName): AudioClip | null {
    if (name in this.clips) return this.clips[name];
    if (this.loading[name]) return null;
    this.loading[name] = true;
    resources.load(CLIP_DIR + '/' + name, AudioClip, (err, clip) => {
      this.loading[name] = false;
      if (err || !clip) {
        this.clips[name] = null;
        this.logMissingOnce();
      } else {
        this.clips[name] = clip;
      }
      this.preloadTick();
    });
    return null;
  }

  /** 预加载的进度计数 */
  private preloadTick() {
    if (this.preloadLeft <= 0) return;
    this.preloadLeft -= 1;
    if (this.preloadLeft > 0) return;
    this.preloadLeft = 0;
  }

  /** 当前缺文件的音效名 */
  missingSounds(): SoundName[] {
    return SOUND_NAMES.filter((n) => this.clips[n] === null);
  }

  /** 是否已经至少成功加载了一个音效文件 */
  hasAnyLoadedSound(): boolean {
    return SOUND_NAMES.some((n) => this.clips[n] !== null && this.clips[n] !== undefined);
  }

  private logMissingOnce(): void {
    if (this.missingLogged) return;
    this.missingLogged = true;
  }

  /** 预加载全部音效。开局调一次,免得第一次点击的那一声被漏掉 */
  preload(): void {
    if (this.preloadLeft > 0) return;
    this.preloadLeft = SOUND_NAMES.length;
    for (const n of SOUND_NAMES) this.clipOf(n);
  }

  /** 改音量:立刻作用到所有播放源,并存盘 */
  setVolume(v: number): void {
    SaveManager.setVolume(v);
    const vol = SaveManager.get().volume;
    for (const src of this.voices) if (src && src.isValid) src.volume = vol;
    if (this.music && this.music.isValid) this.music.volume = vol;
  }

  /** 音效开关。关掉时把正在响的也停掉 */
  setSoundOn(on: boolean): void {
    SaveManager.setSoundOn(on);
    if (!on) {
      for (const src of this.voices) if (src && src.isValid) src.stop();
    }
  }

  /** 音乐开关 */
  setMusicOn(on: boolean): void {
    SaveManager.setMusicOn(on);
    if (!on) {
      if (this.music && this.music.isValid) this.music.stop();
    } else if (!this.suspended) {
      this.playMusic();
    }
  }

  /** 切后台或拉起激励视频时挂起全部音频 */
  suspend(): void {
    this.suspended = true;
    for (const src of this.voices) if (src && src.isValid) src.stop();
    if (this.music && this.music.isValid && this.music.playing) this.music.pause();
  }

  /** 回到前台或广告关闭后恢复背景音乐 */
  resume(): void {
    this.suspended = false;
    if (SaveManager.get().musicOn && this.music && this.music.isValid && !this.music.playing) {
      this.music.play();
    }
  }

  /** 循环播背景音乐。没有 bgm 文件时什么都不做,也不会报错 */
  playMusic(): void {
    if (!this.audioNode || !this.audioNode.isValid) return;
    if (!SaveManager.get().musicOn || this.suspended) return;
    if (this.musicTried) {
      if (this.music && this.music.isValid && !this.music.playing) this.music.play();
      return;
    }
    this.musicTried = true;
    resources.load(CLIP_DIR + '/' + MUSIC_NAME, AudioClip, (err, clip) => {
      if (err || !clip || !this.audioNode || !this.audioNode.isValid) return;
      const src = this.audioNode.addComponent(AudioSource);
      src.playOnAwake = false;
      src.loop = true;
      src.volume = SaveManager.get().volume;
      src.clip = clip;
      this.music = src;
      if (SaveManager.get().musicOn && !this.suspended) src.play();
    });
  }
}

/** 全局唯一入口 */
export const AudioManager = new AudioManagerImpl();
