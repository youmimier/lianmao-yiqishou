import { AudioClip, AudioSource, Node, resources } from 'cc';
import { SaveManager } from '../save/SaveManager';

/**
 * 音效/音乐管理(单例)。
 *
 * 现在仓库里**一个音频文件都没有**,所以这个模块的第一要务是:
 * 没有文件时静音、不报错、不卡帧、不刷屏。以后美术把文件放进
 * `assets/resources/audio/` 就自动生效,不用改这里的任何一行。
 *
 * 文件命名规则:
 *   assets/resources/audio/tap.mp3   点击物品
 *   assets/resources/audio/pick.mp3  放进暂存槽
 *   assets/resources/audio/drop.mp3  收进箱子
 *   assets/resources/audio/win.mp3   通关
 *   assets/resources/audio/cat.mp3   猫被点/猫有反应
 *   assets/resources/audio/bgm.mp3   背景音乐(可选,没有就一直没音乐)
 *
 * 三个硬约束:
 * 1. 同时最多 MAX_VOICES 路音效,连点时多出来的直接丢掉,不叠成噪音、不建新节点;
 * 2. 加载失败只记一次日志,不会每帧重试;
 * 3. 开关和音量存在 SaveManager 里,下次进来还是上次的设置。
 */

/** 音效名。和 resources/audio 下的文件名一一对应 */
export type SoundName = 'tap' | 'pick' | 'drop' | 'win' | 'cat';

/** 所有音效名,加载和预检都按这个列表走 */
const SOUND_NAMES: SoundName[] = ['tap', 'pick', 'drop', 'win', 'cat'];

/** 同时最多几路音效。手机小游戏不需要更多,多了只是噪音 */
const MAX_VOICES = 3;

/** 音频资源目录(相对 assets/resources) */
const CLIP_DIR = 'audio';

/**
 * 文件名 ↔ 触发点对照表。**这是唯一真相**:以后往里丢文件,名字对上这里就生效,不用改代码。
 * 表里是"音效名 = 文件名",触发点只在这里的记录里、代码注释里各写一次。
 *   tap  点物品 / 点暂存槽         onTapItem、onTapSlot
 *   pick 物品放进暂存槽            onTapItem/onTapSlot 成功且 kind==='slot'
 *   drop 物品收进分类箱            onTapItem/onTapSlot 成功且 kind==='bin'
 *   win  通关                      onTapItem/onTapSlot 的 status==='won'
 *   cat  点猫、猫扒东西、打架阶段   onTapCat、handleCatEvents 的 mischief/CATFIGHT_*
 *   bgm  背景音乐(可选,循环)      start() 里的 playMusic()
 */
const SOUND_TRIGGERS: { [name: string]: string } = {
  tap: '点物品 / 点暂存槽',
  pick: '放进暂存槽',
  drop: '收进分类箱',
  win: '通关',
  cat: '点猫 / 猫扒东西 / 打架',
  bgm: '背景音乐(循环,可选)',
};
/** 背景音乐的文件名 */
const MUSIC_NAME = 'bgm';

/** 播放器节点常驻在这个名字下,方便在节点树里一眼找到 */
const HOST_NAME = 'audio';

class AudioManagerImpl {
  /** 播放器挂靠的节点(由 GameView 在 start() 里给) */
  private host: Node | null = null;
  /** 音效播放源池,长度固定 = MAX_VOICES */
  private voices: AudioSource[] = [];
  /** 按播放次数轮流使用,配合 playing 判断实现"最多 3 路" */
  private nextVoice = 0;
  /**
   * 已经查过的资源:AudioClip = 有;null = 查过了确实没有。
   * 用"键是否存在"区分"没查过"和"查过但空",避免每帧重复 load。
   */
  private clips: { [name: string]: AudioClip | null } = {};
  /** 正在加载的名字,避免同一帧里并发重复加载 */
  private loading: { [name: string]: boolean } = {};
  /** 缺文件的日志只打一次,不然 5 个音效会刷 5 行 */
  private missingLogged = false;
  /** 预加载还在等几个文件回来;归零时汇总报一次缺哪些 */
  private preloadLeft = -1;

  /** 背景音乐播放源,第一次用到才建 */
  private music: AudioSource | null = null;
  private musicTried = false;

  /**
   * 挂到界面节点上。GameView.start() 里调一次就够。
   * 重复调用是安全的(第二次直接返回)。
   */
  attach(host: Node): void {
    if (this.host && this.host.isValid) return;
    this.host = host;
    const n = new Node(HOST_NAME);
    n.layer = host.layer;
    host.addChild(n);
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

  /** 播一个音效。没文件、关了音效、还没挂节点 —— 全部安静返回 */
  play(name: SoundName): void {
    const data = SaveManager.get();
    if (!data.soundOn) return;
    if (!this.host || !this.host.isValid) return;
    const clip = this.clipOf(name);
    if (!clip) return;
    const src = this.takeVoice();
    if (!src) return; // 3 路都在响:这一声丢掉,不排队也不叠
    src.volume = data.volume;
    src.playOneShot(clip, data.volume);
  }

  /**
   * 取一个空闲播放源。全都在响时返回 null —— 宁可少一声,也不让连点把声音叠成一团。
   * 用 nextVoice 轮转,避免总是抢同一个源。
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
    return null; // 第一次调用必然还没加载完,这一声就是没有,别等
  }

  /** 预加载的进度计数:全部回来后汇总报一次"哪些音效没有文件" */
  private preloadTick() {
    if (this.preloadLeft <= 0) return;
    this.preloadLeft -= 1;
    if (this.preloadLeft > 0) return;
    this.preloadLeft = 0;
    const missing = this.missingSounds();
    if (missing.length === 0) {
      console.log('[AudioManager] 音效文件齐全:' + SOUND_NAMES.join(' / '));
    } else {
      console.log(
        '[AudioManager] 还没有音频文件: ' + missing.join(' / ') +
        ' —— 放进 assets/resources/' + CLIP_DIR + '/ 同名 .mp3 或 .wav 即自动生效。对照表: ' +
        Object.keys(SOUND_TRIGGERS).map((k) => k + '=' + SOUND_TRIGGERS[k]).join('; '),
      );
    }
  }

  /** 当前缺文件的音效名(设置面板或调试时可以直接用) */
  missingSounds(): SoundName[] {
    return SOUND_NAMES.filter((n) => this.clips[n] === null);
  }

  private logMissingOnce(): void {
    if (this.missingLogged) return;
    this.missingLogged = true;
    console.log('[AudioManager] resources/' + CLIP_DIR + '/ 下还没有音频文件(或还没导入完),音效保持静音;放入文件后自动生效');
  }

  /** 预加载全部音效。开局调一次,免得第一次点击的那一声被漏掉 */
  preload(): void {
    if (this.preloadLeft > 0) return; // 已经在预加载了,别重复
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

  /** 音效开关。关掉时把正在响的也停掉,不然"关了还在响"会显得没生效 */
  setSoundOn(on: boolean): void {
    SaveManager.setSoundOn(on);
    if (!on) {
      for (const src of this.voices) if (src && src.isValid) src.stop();
    }
  }

  /** 音乐开关。现在没有音乐文件,开关先存好,有文件后 playMusic 才会真的响 */
  setMusicOn(on: boolean): void {
    SaveManager.setMusicOn(on);
    if (!on) {
      if (this.music && this.music.isValid) this.music.stop();
    } else {
      this.playMusic();
    }
  }

  /** 循环播背景音乐。没有 bgm 文件时什么都不做,也不会报错 */
  playMusic(): void {
    if (!this.host || !this.host.isValid) return;
    if (!SaveManager.get().musicOn) return;
    if (this.musicTried) {
      if (this.music && this.music.isValid && !this.music.playing) this.music.play();
      return;
    }
    this.musicTried = true;
    resources.load(CLIP_DIR + '/' + MUSIC_NAME, AudioClip, (err, clip) => {
      if (err || !clip || !this.host || !this.host.isValid) return;
      const src = this.host.addComponent(AudioSource);
      src.playOnAwake = false;
      src.loop = true;
      src.volume = SaveManager.get().volume;
      src.clip = clip;
      this.music = src;
      if (SaveManager.get().musicOn) src.play();
    });
  }
}

/** 全局唯一入口 */
export const AudioManager = new AudioManagerImpl();
