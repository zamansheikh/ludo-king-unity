import { assetManager, resources } from 'cc';
import { WebBridge } from '../net/web-bridge';
import { Profile } from './profile';

export type Sfx = 'click' | 'dice_roll' | 'dice_land' | 'step' | 'capture' | 'home' | 'six' | 'turn_lost' | 'your_turn' | 'win' | 'lose' | 'coins' | 'tick' | 'pop';

const NAMES: Sfx[] = ['click', 'dice_roll', 'dice_land', 'step', 'capture', 'home', 'six', 'turn_lost', 'your_turn', 'win', 'lose', 'coins', 'tick', 'pop'];
const WAV: Sfx[] = ['click', 'step', 'tick', 'pop'];
const MUSIC_VOLUME = 0.26;

/**
 * Sound effects and the background loop from assets/resources/audio. Played
 * through Web Audio, which starts at once and can shift the pitch of a step.
 * To change a sound, replace its file and keep the name.
 */
class AudioPlayer {
    private ctx: AudioContext | null = null;
    private buffers = new Map<string, AudioBuffer>();
    private music: AudioBufferSourceNode | null = null;

    init(): void {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        try {
            this.ctx = new Ctx();
        } catch (e) {
            return;
        }
        // Browsers keep sound off until the first touch.
        const wake = (): void => { this.resume(); };
        for (const type of ['touchend', 'pointerup', 'mousedown', 'keydown']) window.addEventListener(type, wake, true);
        document.addEventListener('visibilitychange', () => {
            if (!this.ctx) return;
            if (document.hidden) this.ctx.suspend().catch(() => { /* already closed */ });
            else this.resume();
        });
        for (const n of NAMES) this.load('sfx_' + n, WAV.indexOf(n) >= 0 ? '.wav' : '.mp3');
        this.load('music_lobby', '.mp3', () => this.applySettings());
        Profile.changed.on(() => this.applySettings());
    }

    private resume(): void {
        if (this.ctx && this.ctx.state !== 'running' && !document.hidden) this.ctx.resume().catch(() => { /* needs a touch */ });
    }

    private load(name: string, ext: string, done?: () => void): void {
        const info = resources.getInfoWithPath('audio/' + name);
        if (!info) {
            console.warn('Missing sound: ' + name);
            return;
        }
        const url = assetManager.utils.getUrlWithUuid(info.uuid, { isNative: true, nativeExt: ext });
        fetch(url).then(r => r.arrayBuffer()).then(bytes => new Promise<AudioBuffer>((ok, bad) => this.ctx!.decodeAudioData(bytes, ok, bad)))
            .then(buffer => {
                this.buffers.set(name, buffer);
                if (done) done();
            })
            .catch(() => console.warn('Sound not loaded: ' + name));
    }

    private applySettings(): void {
        const want = Profile.data.music;
        if (want && !this.music) this.music = this.start('music_lobby', MUSIC_VOLUME, 1, true);
        if (!want && this.music) {
            this.music.stop();
            this.music = null;
        }
    }

    private start(name: string, volume: number, pitch: number, loop: boolean): AudioBufferSourceNode | null {
        const buffer = this.buffers.get(name);
        if (!this.ctx || !buffer) return null;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = pitch;
        source.loop = loop;
        const gain = this.ctx.createGain();
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(this.ctx.destination);
        source.start();
        return source;
    }

    play(name: Sfx, volume = 1, pitch = 1): void {
        // Before the first touch nothing can be heard, and queued sounds would all play at once.
        if (!Profile.data.sound || !this.ctx || this.ctx.state !== 'running') return;
        this.start('sfx_' + name, volume, pitch, false);
    }

    vibrate(ms = 40): void {
        if (Profile.data.vibration) WebBridge.vibrate(ms);
    }
}

export const Sound = new AudioPlayer();
