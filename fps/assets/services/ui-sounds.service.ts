import { AssetSystem, AudioMixerSystem, AudioSystem, Service } from '@brave/core';
import { mixerChannelId, MIXER_FX } from '../scripts/shared/sound';

/** The sounds of the menus: the focus moved, something was chosen, a step back, a step of a slider, something that cannot be done. */
export type UiSound = 'move' | 'confirm' | 'back' | 'slider' | 'error';

// The least time between two of the same, in milliseconds: a slider dragged or a pointer swept over a list says a few, not a flood. A sound that comes sooner is dropped, not queued.
const GAP: Record<UiSound, number> = { move: 60, confirm: 90, back: 90, slider: 75, error: 160 };

/**
 * The interface sounds of the menus (the main menu and the settings page). The clips are the ones the Game Flow Config of the persistent scene names ("Interface Sounds": that is the one place, and
 * what makes a build ship them); with no config in the scenes (a level played alone in the editor) the menus are silent. They go to the mixer's `FX` channel, so the player's Effects Volume (and the Master) apply,
 * and they are plain buffer sources on the audio context, as the Journal's logs: they play while the game is paused behind a menu.
 *
 * The page asks for them (`play()` through the Bridge) for what the pointer and the pad do on it, and the `GameFlow` service for the rows of the main menu that it moves itself.
 */
@Service()
export class UiSounds {

  private clips: Partial<Record<UiSound, string>> = {};
  private buffers = new Map<string, AudioBuffer>();
  private loading = new Set<string>();
  private played: Partial<Record<UiSound, number>> = {};

  /**
   * What the `GameFlowConfig` names: the clips are decoded now, so that the first sound is not late. The first clip given for a sound is kept: that is the project's own, from the scenes the Play started with, and a
   * load builds the persistent scene again from a save that may hold none (a save made before the sounds were there).
   */
  configure(clips: Partial<Record<UiSound, string>>): void {
    (Object.entries(clips) as [UiSound, string][]).forEach(([name, id]) => { if (id) this.clips[name] ||= id; });
    Object.values(this.clips).forEach(id => void this.load(id));
  }

  /** Plays one, unless the same was played a moment ago. Nothing happens with no clip for it, or before the browser lets the page make sound. */
  play(name: UiSound): void {
    const id = this.clips[name];
    if (!id) return;

    const now = performance.now();
    if (now - (this.played[name] ?? -Infinity) < GAP[name]) return;

    const buffer = this.buffers.get(id);
    if (!buffer) { void this.load(id); return; }
    // A context that is still held (no gesture yet) would keep the sound and let it out later, all at once.
    if (AudioSystem.context.state !== 'running') return;

    this.played[name] = now;
    this.start(buffer);
  }

  private start(buffer: AudioBuffer): void {
    const node = AudioSystem.context.createBufferSource();
    node.buffer = buffer;
    node.connect(AudioMixerSystem.inputOf(mixerChannelId(MIXER_FX)));
    node.onended = () => node.disconnect();
    node.start();
  }

  private async load(id: string | undefined): Promise<void> {
    if (!id || this.buffers.has(id) || this.loading.has(id)) return;

    this.loading.add(id);
    try {
      const asset = await AssetSystem.load(id);
      // `decodeAudioData` takes the bytes it is given, and the asset's own are shared: it gets a copy.
      if (asset) this.buffers.set(id, await AudioSystem.context.decodeAudioData(asset.toArrayBuffer().slice(0)));
    } catch (error) {
      console.warn(`[UiSounds] could not load "${id}":`, error);
    } finally {
      this.loading.delete(id);
    }
  }
}
