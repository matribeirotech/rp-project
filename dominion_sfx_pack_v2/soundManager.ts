// DOMINION Sound Manager v2 (Stereo Web Audio API + Variações + Anti-Repetição)
// Copie a pasta `sfx/` para `public/sfx/` no seu projeto Vite.

export type SoundId =
  | 'gather_wood'
  | 'gather_stone'
  | 'gather_metal'
  | 'gather_food'
  | 'select_villager'
  | 'select_military'
  | 'command_move'
  | 'command_attack'
  | 'attack_hit'
  | 'recruit_unit'
  | 'build_place'
  | 'build_complete'
  | 'era_upgrade'
  | 'ui_click'
  | 'ui_hover'
  | 'ui_error'
  | 'alert_warning';

const SOUND_MANIFEST: Record<SoundId, string[]> = {
  gather_wood: [
    '/sfx/gather/gather_wood_1.wav',
    '/sfx/gather/gather_wood_2.wav',
    '/sfx/gather/gather_wood_3.wav',
  ],
  gather_stone: [
    '/sfx/gather/gather_stone_1.wav',
    '/sfx/gather/gather_stone_2.wav',
    '/sfx/gather/gather_stone_3.wav',
  ],
  gather_metal: [
    '/sfx/gather/gather_metal_1.wav',
    '/sfx/gather/gather_metal_2.wav',
  ],
  gather_food: [
    '/sfx/gather/gather_food_1.wav',
    '/sfx/gather/gather_food_2.wav',
  ],
  select_villager: [
    '/sfx/units/select_villager_1.wav',
    '/sfx/units/select_villager_2.wav',
  ],
  select_military: ['/sfx/units/select_military.wav'],
  command_move: ['/sfx/units/command_move.wav'],
  command_attack: ['/sfx/units/command_attack.wav'],
  attack_hit: [
    '/sfx/units/attack_hit_1.wav',
    '/sfx/units/attack_hit_2.wav',
  ],
  recruit_unit: ['/sfx/units/recruit_unit.wav'],
  build_place: ['/sfx/build/build_place.wav'],
  build_complete: ['/sfx/build/build_complete.wav'],
  era_upgrade: ['/sfx/build/era_upgrade.wav'],
  ui_click: ['/sfx/ui/ui_click.wav'],
  ui_hover: ['/sfx/ui/ui_hover.wav'],
  ui_error: ['/sfx/ui/ui_error.wav'],
  alert_warning: ['/sfx/ui/alert_warning.wav'],
};

export interface PlayOptions {
  volume?: number;       // 0.0 a 1.0 (padrão: 0.8)
  pitchJitter?: number;  // variação sutil de pitch (padrão: 0.04 = ±4%)
  cooldownMs?: number;   // evita empilhamento/clipping (padrão: 45ms)
}

class DominionSoundManager {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private lastPlayed = new Map<SoundId, number>();
  private lastVariantIdx = new Map<SoundId, number>();
  private masterVolume = 0.8;
  private muted = false;
  private preloaded = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  async preloadAll(): Promise<void> {
    if (this.preloaded) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const urls = Array.from(new Set(Object.values(SOUND_MANIFEST).flat()));
    await Promise.all(
      urls.map(async (url) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(url, buf);
        } catch {
          // Ignora falha individual
        }
      })
    );
    this.preloaded = true;
  }

  private pickVariant(id: SoundId): string {
    const list = SOUND_MANIFEST[id];
    if (list.length === 1) return list[0];
    const prev = this.lastVariantIdx.get(id) ?? -1;
    let idx = Math.floor(Math.random() * list.length);
    if (idx === prev) idx = (idx + 1) % list.length;
    this.lastVariantIdx.set(id, idx);
    return list[idx];
  }

  play(id: SoundId, opts: PlayOptions = {}): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const nowMs = performance.now();
    const cooldown = opts.cooldownMs ?? 45;
    if (nowMs - (this.lastPlayed.get(id) ?? 0) < cooldown) return;
    this.lastPlayed.set(id, nowMs);

    const url = this.pickVariant(id);
    const buffer = this.buffers.get(url);

    if (!buffer) {
      void fetch(url)
        .then((r) => r.arrayBuffer())
        .then((ab) => ctx.decodeAudioData(ab))
        .then((decoded) => {
          this.buffers.set(url, decoded);
          this.trigger(ctx, decoded, opts);
        })
        .catch(() => {});
      return;
    }

    this.trigger(ctx, buffer, opts);
  }

  private trigger(ctx: AudioContext, buffer: AudioBuffer, opts: PlayOptions): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const jitter = opts.pitchJitter ?? 0.04;
    if (jitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * jitter;
    }

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, (opts.volume ?? 0.8) * this.masterVolume));

    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
  }

  setMasterVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }
}

export const sfx = new DominionSoundManager();
