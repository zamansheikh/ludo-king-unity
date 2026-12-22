using System.Collections.Generic;
using RoyalLudo.App;
using UnityEngine;

namespace RoyalLudo.Audio
{
    public enum Sfx
    {
        Click,
        DiceRoll,
        DiceLand,
        Step,
        Capture,
        Home,
        Six,
        TurnLost,
        YourTurn,
        Win,
        Lose,
        Coins,
        Tick,
        Pop,
    }

    /// <summary>
    /// Plays sound effects and a background loop. Clips are synthesised at
    /// start-up as placeholders; drop real clips into Resources/Audio with the
    /// same names (sfx_click, sfx_dice_roll, ..., music_lobby) to replace them.
    /// </summary>
    public sealed class AudioManager : MonoBehaviour
    {
        private static AudioManager _instance;
        private readonly Dictionary<Sfx, AudioClip> _clips = new Dictionary<Sfx, AudioClip>();
        private AudioSource _sfx;
        private AudioSource _music;

        public static AudioManager Create(Transform parent)
        {
            var go = new GameObject("Audio");
            go.transform.SetParent(parent, false);
            return go.AddComponent<AudioManager>();
        }

        private void Awake()
        {
            _instance = this;
            // Without a listener in the scene every sound plays at zero volume.
            if (FindAnyObjectByType<AudioListener>() == null) gameObject.AddComponent<AudioListener>();
            _sfx = gameObject.AddComponent<AudioSource>();
            _sfx.playOnAwake = false;
            _music = gameObject.AddComponent<AudioSource>();
            _music.loop = true;
            _music.volume = 0.32f;
            _music.playOnAwake = false;

            foreach (Sfx s in System.Enum.GetValues(typeof(Sfx)))
            {
                var file = Resources.Load<AudioClip>("Audio/" + FileName(s));
                _clips[s] = file != null ? file : SfxSynth.Make(s);
            }
            var music = Resources.Load<AudioClip>("Audio/music_lobby");
            _music.clip = music != null ? music : SfxSynth.MakeMusic();
            Profile.Changed += ApplySettings;
            ApplySettings();
        }

        private void OnDestroy() => Profile.Changed -= ApplySettings;

        private static string FileName(Sfx s)
        {
            var n = s.ToString();
            var sb = new System.Text.StringBuilder("sfx");
            foreach (var ch in n)
            {
                if (char.IsUpper(ch)) sb.Append('_');
                sb.Append(char.ToLowerInvariant(ch));
            }
            return sb.ToString();
        }

        private void ApplySettings()
        {
            var wantMusic = Profile.Data.music;
            if (wantMusic && !_music.isPlaying) _music.Play();
            if (!wantMusic && _music.isPlaying) _music.Stop();
        }

        public static void Play(Sfx s, float volume = 1f, float pitch = 1f)
        {
            if (_instance == null || !Profile.Data.sound) return;
            if (!_instance._clips.TryGetValue(s, out var clip) || clip == null) return;
            _instance._sfx.pitch = pitch;
            _instance._sfx.PlayOneShot(clip, volume);
        }

        public static void Vibrate(int ms = 40)
        {
            if (!Profile.Data.vibration) return;
            Net.WebBridge.Vibrate(ms);
        }
    }

    /// <summary>Builds placeholder sound effects from simple waveforms.</summary>
    public static class SfxSynth
    {
        private const int Rate = 22050;

        public static AudioClip Make(Sfx s)
        {
            switch (s)
            {
                case Sfx.Click: return Tone("click", new[] { 880f }, 0.05f, Wave.Sine, 0.5f);
                case Sfx.Pop: return Sweep("pop", 400f, 900f, 0.08f, 0.5f);
                case Sfx.DiceRoll: return Rattle("dice_roll", 0.55f, 14);
                case Sfx.DiceLand: return Rattle("dice_land", 0.12f, 2);
                case Sfx.Step: return Tone("step", new[] { 660f }, 0.06f, Wave.Triangle, 0.45f);
                case Sfx.Capture: return Sweep("capture", 700f, 120f, 0.35f, 0.7f);
                case Sfx.Home: return Tone("home", new[] { 523f, 659f, 784f, 1047f }, 0.09f, Wave.Triangle, 0.55f);
                case Sfx.Six: return Tone("six", new[] { 784f, 1047f }, 0.1f, Wave.Square, 0.25f);
                case Sfx.TurnLost: return Tone("turn_lost", new[] { 392f, 330f, 262f }, 0.13f, Wave.Square, 0.25f);
                case Sfx.YourTurn: return Tone("your_turn", new[] { 659f, 988f }, 0.09f, Wave.Sine, 0.5f);
                case Sfx.Win: return Tone("win", new[] { 523f, 659f, 784f, 659f, 784f, 1047f }, 0.13f, Wave.Triangle, 0.55f);
                case Sfx.Lose: return Tone("lose", new[] { 523f, 466f, 415f, 349f }, 0.18f, Wave.Triangle, 0.45f);
                case Sfx.Coins: return Tone("coins", new[] { 1319f, 1568f, 1319f, 1760f }, 0.05f, Wave.Sine, 0.4f);
                case Sfx.Tick: return Tone("tick", new[] { 1200f }, 0.03f, Wave.Square, 0.2f);
                default: return Tone("blip", new[] { 600f }, 0.05f, Wave.Sine, 0.4f);
            }
        }

        private enum Wave { Sine, Square, Triangle }

        private static float Osc(Wave w, float phase)
        {
            switch (w)
            {
                case Wave.Square: return Mathf.Sin(phase) >= 0 ? 1f : -1f;
                case Wave.Triangle: return Mathf.PingPong(phase / Mathf.PI, 2f) - 1f;
                default: return Mathf.Sin(phase);
            }
        }

        private static AudioClip Tone(string name, float[] notes, float noteLen, Wave wave, float gain)
        {
            var per = Mathf.CeilToInt(noteLen * Rate);
            var data = new float[per * notes.Length];
            for (var n = 0; n < notes.Length; n++)
            {
                var phase = 0f;
                for (var i = 0; i < per; i++)
                {
                    var t = i / (float)per;
                    var env = Mathf.Min(1f, t * 20f) * (1f - t);
                    phase += 2f * Mathf.PI * notes[n] / Rate;
                    data[n * per + i] = Osc(wave, phase) * env * gain;
                }
            }
            return Clip(name, data);
        }

        private static AudioClip Sweep(string name, float from, float to, float len, float gain)
        {
            var count = Mathf.CeilToInt(len * Rate);
            var data = new float[count];
            var phase = 0f;
            for (var i = 0; i < count; i++)
            {
                var t = i / (float)count;
                phase += 2f * Mathf.PI * Mathf.Lerp(from, to, t) / Rate;
                data[i] = Mathf.Sin(phase) * (1f - t) * Mathf.Min(1f, t * 30f) * gain;
            }
            return Clip(name, data);
        }

        private static AudioClip Rattle(string name, float len, int hits)
        {
            var rng = new System.Random(7);
            var count = Mathf.CeilToInt(len * Rate);
            var data = new float[count];
            for (var h = 0; h < hits; h++)
            {
                var start = (int)(count * (h / (float)hits) * (0.6f + 0.4f * (float)rng.NextDouble()));
                var hitLen = (int)(Rate * 0.025f);
                var amp = 0.5f * (1f - h / (float)(hits + 1));
                for (var i = 0; i < hitLen && start + i < count; i++)
                {
                    var env = 1f - i / (float)hitLen;
                    data[start + i] += ((float)rng.NextDouble() * 2f - 1f) * env * amp;
                }
            }
            return Clip(name, data);
        }

        /// <summary>A gentle eight-bar pentatonic loop.</summary>
        public static AudioClip MakeMusic()
        {
            const float bpm = 96f;
            var beat = 60f / bpm;
            int[] melody = { 0, 2, 4, 7, 4, 2, 9, 7, 0, 4, 7, 9, 7, 4, 2, 0, 2, 4, 2, 0, -3, 0, 2, 4, 7, 9, 7, 4, 2, 4, 0, -1 };
            int[] bass = { 0, 0, -5, -5, -3, -3, -7, -7 };
            var noteLen = Mathf.CeilToInt(beat * 0.5f * Rate);
            var total = melody.Length * noteLen;
            var data = new float[total];
            for (var n = 0; n < melody.Length; n++)
            {
                if (melody[n] < -2 && n % 3 == 0) continue;
                var f = 392f * Mathf.Pow(2f, melody[n] / 12f);
                var phase = 0f;
                for (var i = 0; i < noteLen; i++)
                {
                    var t = i / (float)noteLen;
                    phase += 2f * Mathf.PI * f / Rate;
                    data[n * noteLen + i] += (Mathf.Sin(phase) + 0.3f * Mathf.Sin(phase * 2f)) * Mathf.Min(1f, t * 25f) * Mathf.Pow(1f - t, 1.5f) * 0.16f;
                }
            }
            var barLen = total / bass.Length;
            for (var b = 0; b < bass.Length; b++)
            {
                var f = 98f * Mathf.Pow(2f, bass[b] / 12f);
                var phase = 0f;
                for (var i = 0; i < barLen; i++)
                {
                    var t = i / (float)barLen;
                    phase += 2f * Mathf.PI * f / Rate;
                    data[b * barLen + i] += Mathf.Sin(phase) * Mathf.Min(1f, t * 10f) * (1f - t * 0.7f) * 0.14f;
                }
            }
            return Clip("music_lobby", data);
        }

        private static AudioClip Clip(string name, float[] data)
        {
            var clip = AudioClip.Create(name, data.Length, 1, Rate, false);
            clip.SetData(data, 0);
            return clip;
        }
    }
}
