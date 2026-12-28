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
    /// Plays sound effects and a background loop from Resources/Audio. To change
    /// a sound, replace its file and keep the name (sfx_click, sfx_dice_roll,
    /// ..., music_lobby).
    /// </summary>
    public sealed class AudioManager : MonoBehaviour
    {
        private static AudioManager _instance;
        private readonly Dictionary<Sfx, AudioClip> _clips = new Dictionary<Sfx, AudioClip>();
        private AudioSource _sfx;
        private AudioSource _pitched;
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
            // Pitch applies to everything on a source, so shifted sounds get their own.
            _pitched = gameObject.AddComponent<AudioSource>();
            _pitched.playOnAwake = false;
            _music = gameObject.AddComponent<AudioSource>();
            _music.loop = true;
            _music.volume = 0.26f;
            _music.playOnAwake = false;

            foreach (Sfx s in System.Enum.GetValues(typeof(Sfx)))
            {
                var clip = Resources.Load<AudioClip>("Audio/" + FileName(s));
                if (clip == null) Debug.LogWarning("Missing sound: " + FileName(s));
                _clips[s] = clip;
            }
            _music.clip = Resources.Load<AudioClip>("Audio/music_lobby");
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
            var source = Mathf.Approximately(pitch, 1f) ? _instance._sfx : _instance._pitched;
            if (source == _instance._pitched) source.pitch = pitch;
            source.PlayOneShot(clip, volume);
        }

        public static void Vibrate(int ms = 40)
        {
            if (!Profile.Data.vibration) return;
            Net.WebBridge.Vibrate(ms);
        }
    }
}
