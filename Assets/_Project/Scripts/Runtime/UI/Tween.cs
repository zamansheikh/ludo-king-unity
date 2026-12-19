using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

namespace RoyalLudo.UI
{
    public enum Ease
    {
        Linear,
        OutQuad,
        InQuad,
        InOutQuad,
        OutBack,
        OutCubic,
        OutBounce,
    }

    /// <summary>
    /// Small coroutine tween library. One running tween per (target, channel):
    /// starting a new one replaces the old.
    /// </summary>
    public sealed class Tween : MonoBehaviour
    {
        private static Tween _runner;
        private readonly Dictionary<(UnityEngine.Object, string), Coroutine> _running = new Dictionary<(UnityEngine.Object, string), Coroutine>();

        private static Tween Runner
        {
            get
            {
                if (_runner != null) return _runner;
                var go = new GameObject("Tween");
                DontDestroyOnLoad(go);
                _runner = go.AddComponent<Tween>();
                return _runner;
            }
        }

        public static float Evaluate(Ease ease, float t)
        {
            t = Mathf.Clamp01(t);
            switch (ease)
            {
                case Ease.OutQuad: return 1f - (1f - t) * (1f - t);
                case Ease.InQuad: return t * t;
                case Ease.InOutQuad: return t < 0.5f ? 2f * t * t : 1f - Mathf.Pow(-2f * t + 2f, 2f) / 2f;
                case Ease.OutCubic: return 1f - Mathf.Pow(1f - t, 3f);
                case Ease.OutBack:
                    const float c1 = 1.70158f;
                    const float c3 = c1 + 1f;
                    return 1f + c3 * Mathf.Pow(t - 1f, 3f) + c1 * Mathf.Pow(t - 1f, 2f);
                case Ease.OutBounce:
                    const float n1 = 7.5625f;
                    const float d1 = 2.75f;
                    if (t < 1f / d1) return n1 * t * t;
                    if (t < 2f / d1) return n1 * (t -= 1.5f / d1) * t + 0.75f;
                    if (t < 2.5f / d1) return n1 * (t -= 2.25f / d1) * t + 0.9375f;
                    return n1 * (t -= 2.625f / d1) * t + 0.984375f;
                default: return t;
            }
        }

        public static Coroutine Run(UnityEngine.Object target, string channel, float duration, Ease ease, Action<float> step, Action done = null)
        {
            // While baking prefabs in the editor there is no frame loop: jump to the end state.
            if (!Application.isPlaying)
            {
                step(1f);
                return null;
            }
            var r = Runner;
            var key = (target, channel);
            if (r._running.TryGetValue(key, out var old) && old != null) r.StopCoroutine(old);
            var co = r.StartCoroutine(r.Routine(key, target, duration, ease, step, done));
            r._running[key] = co;
            return co;
        }

        public static void Kill(UnityEngine.Object target, string channel)
        {
            if (_runner == null) return;
            var r = _runner;
            var key = (target, channel);
            if (r._running.TryGetValue(key, out var co) && co != null) r.StopCoroutine(co);
            r._running.Remove(key);
        }

        public static Coroutine Play(IEnumerator routine) => Application.isPlaying ? Runner.StartCoroutine(routine) : null;

        public static void Stop(Coroutine co)
        {
            if (co != null && _runner != null) _runner.StopCoroutine(co);
        }

        public static Coroutine Delay(float seconds, Action action) =>
            Application.isPlaying ? Runner.StartCoroutine(DelayRoutine(seconds, action)) : null;

        private static IEnumerator DelayRoutine(float seconds, Action action)
        {
            yield return new WaitForSeconds(seconds);
            action?.Invoke();
        }

        private IEnumerator Routine((UnityEngine.Object, string) key, UnityEngine.Object target, float duration, Ease ease, Action<float> step, Action done)
        {
            var t = 0f;
            while (t < duration)
            {
                if (target == null) yield break;
                step(Evaluate(ease, t / duration));
                t += Time.deltaTime;
                yield return null;
            }
            if (target == null) yield break;
            step(1f);
            _running.Remove(key);
            done?.Invoke();
        }

        // ── Convenience ────────────────────────────────────────────────────
        public static Coroutine Scale(Transform tr, Vector3 from, Vector3 to, float duration, Ease ease = Ease.OutBack, Action done = null)
        {
            tr.localScale = from;
            return Run(tr, "scale", duration, ease, t => tr.localScale = Vector3.LerpUnclamped(from, to, t), done);
        }

        public static Coroutine Pop(Transform tr, float duration = 0.35f) =>
            Scale(tr, Vector3.one * 0.6f, Vector3.one, duration, Ease.OutBack);

        public static Coroutine Punch(Transform tr, float amount = 0.15f, float duration = 0.25f)
        {
            var baseScale = Vector3.one;
            return Run(tr, "scale", duration, Ease.Linear, t =>
            {
                var s = 1f + Mathf.Sin(t * Mathf.PI) * amount;
                tr.localScale = baseScale * s;
            });
        }

        public static Coroutine Move(RectTransform rt, Vector2 to, float duration, Ease ease = Ease.OutQuad, Action done = null)
        {
            var from = rt.anchoredPosition;
            return Run(rt, "move", duration, ease, t => rt.anchoredPosition = Vector2.LerpUnclamped(from, to, t), done);
        }

        public static Coroutine Fade(CanvasGroup g, float to, float duration, Ease ease = Ease.OutQuad, Action done = null)
        {
            var from = g.alpha;
            return Run(g, "fade", duration, ease, t => g.alpha = Mathf.LerpUnclamped(from, to, t), done);
        }

        public static Coroutine Rotate(Transform tr, float fromZ, float toZ, float duration, Ease ease = Ease.OutQuad)
        {
            return Run(tr, "rotate", duration, ease, t => tr.localEulerAngles = new Vector3(0, 0, Mathf.LerpUnclamped(fromZ, toZ, t)));
        }
    }
}
