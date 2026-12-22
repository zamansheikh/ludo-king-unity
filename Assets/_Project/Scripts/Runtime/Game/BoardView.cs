using System;
using System.Collections;
using System.Collections.Generic;
using RoyalLudo.Audio;
using RoyalLudo.Core;
using RoyalLudo.UI;
using UnityEngine;
using UnityEngine.UI;

namespace RoyalLudo.Game
{
    /// <summary>
    /// The 990x990 board, its pawns and on-board effects. The board rotates so
    /// the local player's yard is always bottom-left; pawns and effects
    /// counter-rotate to stay upright.
    /// </summary>
    public sealed class BoardView
    {
        public const float BoardSize = 990f;
        public const float Cell = 66f;
        private const float Half = BoardSize / 2f;
        // Pawns waiting in their yard are drawn larger than on the track (Figma 5.1).
        private const float YardScale = 1.38f;
        private static readonly Vector2 YardOffset = new Vector2(0f, -16f);

        private static readonly Vector2[] YardOrigins = { new Vector2(0, 9), new Vector2(0, 0), new Vector2(9, 0), new Vector2(9, 9) };
        private static readonly Vector2[] YardSlots = { new Vector2(1.64f, 1.64f), new Vector2(4.36f, 1.64f), new Vector2(1.64f, 4.36f), new Vector2(4.36f, 4.36f) };

        public RectTransform Root { get; }
        public float Angle { get; }
        public event Action<PlayerColor, int> PawnTapped;

        private readonly RectTransform _highlightLayer;
        private readonly RectTransform _pawnLayer;
        private readonly RectTransform _fxLayer;
        private readonly Dictionary<(PlayerColor, int), PawnView> _pawns = new Dictionary<(PlayerColor, int), PawnView>();
        private readonly List<Graphic> _highlights = new List<Graphic>();
        private LudoGame _game;

        public BoardView(Transform parent, string boardId, PlayerColor viewColor)
        {
            Root = Ui.Node(parent, "Board").Place(45, 236, BoardSize, BoardSize);
            Angle = 90f * (int)viewColor;
            Root.localEulerAngles = new Vector3(0, 0, Angle);

            var shadow = Ui.Rounded(Root, new Color(0, 0, 0, 0.45f), false, "Shadow").Stretch(-14f);
            shadow.rectTransform.anchoredPosition = new Vector2(0, -10);

            var tray = Ui.Art(Root, "Art/Board/" + boardId.Replace("board_", "board_tray_"), "Tray");
            tray.rectTransform.sizeDelta = new Vector2(1034, 1034);
            tray.preserveAspect = false;

            var img = Ui.Art(Root, "Art/Board/" + boardId, "BoardArt");
            img.preserveAspect = false;
            img.rectTransform.sizeDelta = new Vector2(1004, 1009);
            img.rectTransform.anchoredPosition = new Vector2(0, -2.5f);

            _highlightLayer = Ui.Node(Root, "Highlights").Stretch();
            _pawnLayer = Ui.Node(Root, "Pawns").Stretch();
            _fxLayer = Ui.Node(Root, "Fx").Stretch();
        }

        public static Vector2 CellPos(GridCell c) =>
            new Vector2((c.Col + 0.5f) * Cell - Half, Half - (c.Row + 0.5f) * Cell);

        public static Vector2 YardPos(PlayerColor color, int slot)
        {
            var o = YardOrigins[(int)color] + YardSlots[slot];
            return new Vector2(o.x * Cell - Half, Half - o.y * Cell);
        }

        public static Vector2 FinishPos(PlayerColor color, int index)
        {
            var spread = (index - 1.5f) * 0.36f;
            Vector2 cell = color switch
            {
                PlayerColor.Red => new Vector2(7.5f + spread, 8.55f),
                PlayerColor.Green => new Vector2(6.45f, 7.5f + spread),
                PlayerColor.Yellow => new Vector2(7.5f - spread, 6.45f),
                _ => new Vector2(8.55f, 7.5f - spread),
            };
            return new Vector2(cell.x * Cell - Half, Half - cell.y * Cell);
        }

        public Vector2 PosFor(PlayerColor color, int pawn, int step)
        {
            if (step < 0) return YardPos(color, pawn);
            if (step >= LudoRules.FinishStep) return FinishPos(color, pawn);
            return CellPos(LudoRules.CellFor(color, step));
        }

        public void Bind(LudoGame game, string pawnSkin)
        {
            _game = game;
            foreach (var color in game.Seats)
            {
                for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                {
                    var view = new PawnView(_pawnLayer, color, p, pawnSkin, -Angle);
                    var c = color;
                    var pawn = p;
                    view.Tapped += () => PawnTapped?.Invoke(c, pawn);
                    _pawns[(color, p)] = view;
                }
            }
            Relayout(false);
        }

        public PawnView Pawn(PlayerColor c, int p) => _pawns[(c, p)];

        public void SetLeft(PlayerColor color)
        {
            for (var p = 0; p < LudoRules.PawnsPerPlayer; p++)
                if (_pawns.TryGetValue((color, p), out var v)) v.SetFaded(true);
        }

        /// <summary>Snap or glide every pawn to its resting slot, spreading shared cells.</summary>
        public void Relayout(bool animate)
        {
            if (_game == null) return;
            var groups = new Dictionary<Vector2, List<PawnView>>();
            foreach (var kv in _pawns)
            {
                var (color, pawn) = kv.Key;
                var step = _game.GetStep(color, pawn);
                Vector2 pos;
                if (step >= LudoRules.FinishStep) pos = FinishPos(color, FinishedIndex(color, pawn));
                else pos = PosFor(color, pawn, step);
                if (!groups.TryGetValue(pos, out var list)) groups[pos] = list = new List<PawnView>();
                list.Add(kv.Value);
            }
            foreach (var kv in groups)
            {
                var n = kv.Value.Count;
                for (var i = 0; i < n; i++)
                {
                    var v = kv.Value[i];
                    var step = _game.GetStep(v.Color, v.Index);
                    var finished = step >= LudoRules.FinishStep;
                    if (step < 0)
                    {
                        v.SetRest(kv.Key, YardOffset, YardScale, animate);
                        v.Root.SetAsLastSibling();
                        continue;
                    }
                    var scale = finished ? 0.62f : n > 1 ? 0.8f : 1f;
                    var offset = n > 1 && !finished ? new Vector2((i - (n - 1) / 2f) * 20f, 0f) : Vector2.zero;
                    v.SetRest(kv.Key, offset, scale, animate);
                    v.Root.SetAsLastSibling();
                }
            }
            SortByDepth();
        }

        private int FinishedIndex(PlayerColor color, int pawn)
        {
            var index = 0;
            for (var p = 0; p < pawn; p++)
                if (_game.GetStep(color, p) >= LudoRules.FinishStep) index++;
            return index;
        }

        /// <summary>Lower pawns on screen draw in front.</summary>
        private void SortByDepth()
        {
            var list = new List<PawnView>(_pawns.Values);
            list.Sort((a, b) => b.ScreenY(Angle).CompareTo(a.ScreenY(Angle)));
            foreach (var v in list) v.Root.SetAsLastSibling();
        }

        public void SetMovable(PlayerColor color, IList<int> pawns, bool interactive)
        {
            foreach (var kv in _pawns)
            {
                var on = kv.Key.Item1 == color && pawns != null && pawns.Contains(kv.Key.Item2);
                kv.Value.SetMovable(on, interactive && on);
            }
        }

        public void ClearMovable()
        {
            foreach (var v in _pawns.Values) v.SetMovable(false, false);
            ClearHighlights();
        }

        /// <summary>Glow the cells a pawn would travel through.</summary>
        public void ShowPath(PlayerColor color, int pawn, int roll)
        {
            ClearHighlights();
            var from = _game.GetStep(color, pawn);
            var to = _game.TargetStep(color, pawn, roll);
            var start = from < 0 ? 0 : from + 1;
            for (var s = start; s <= to; s++)
            {
                var pos = s >= LudoRules.FinishStep ? FinishPos(color, 1) : CellPos(LudoRules.CellFor(color, s));
                var last = s == to;
                var img = Ui.Image(_highlightLayer, Sprites.RoundedSmall, last ? Theme.Ivory.WithAlpha(0.85f) : Theme.GoldLight.WithAlpha(0.45f), "Path");
                img.type = Image.Type.Sliced;
                img.rectTransform.sizeDelta = new Vector2(Cell - 6, Cell - 6);
                img.rectTransform.anchoredPosition = pos;
                _highlights.Add(img);
            }
        }

        /// <summary>Gold squares on the cells each movable pawn would land on (Figma "Destination").</summary>
        public void ShowDestinations(PlayerColor color, IList<int> pawns, int roll)
        {
            ClearHighlights();
            if (pawns == null) return;
            var seen = new HashSet<Vector2>();
            foreach (var pawn in pawns)
            {
                var to = _game.TargetStep(color, pawn, roll);
                var pos = to >= LudoRules.FinishStep ? FinishPos(color, 1) : CellPos(LudoRules.CellFor(color, to));
                if (!seen.Add(pos)) continue;
                var mark = Ui.Frame(_highlightLayer, FrameStyle.GameGold, 10f, "Destination");
                mark.rectTransform.anchorMin = mark.rectTransform.anchorMax = new Vector2(0.5f, 0.5f);
                mark.rectTransform.sizeDelta = new Vector2(Cell, Cell);
                mark.rectTransform.anchoredPosition = pos;
                mark.rectTransform.localEulerAngles = Vector3.zero;
                mark.color = new Color(1f, 1f, 1f, 0.86f);
                _highlights.Add(mark);
            }
        }

        public void ClearHighlights()
        {
            foreach (var h in _highlights)
                if (h != null) UnityEngine.Object.Destroy(h.gameObject);
            _highlights.Clear();
        }

        /// <summary>Hop a pawn cell by cell from <paramref name="from"/> to <paramref name="to"/>.</summary>
        public IEnumerator AnimateMove(PlayerColor color, int pawn, int from, int to)
        {
            var view = _pawns[(color, pawn)];
            view.Root.SetAsLastSibling();
            view.ClearOffset();
            if (from < 0)
            {
                AudioManager.Play(Sfx.Pop);
                yield return view.HopTo(CellPos(LudoRules.CellFor(color, 0)), 0.28f, 70f);
                Burst(CellPos(LudoRules.CellFor(color, 0)), "Art/Effects/fx_land_puff", 120f);
                yield break;
            }
            for (var s = from + 1; s <= to; s++)
            {
                var pos = s >= LudoRules.FinishStep ? FinishPos(color, 1) : CellPos(LudoRules.CellFor(color, s));
                AudioManager.Play(Sfx.Step, 0.7f, 0.9f + 0.03f * (s - from));
                yield return view.HopTo(pos, 0.13f, 26f);
            }
            Burst(view.Root.anchoredPosition, "Art/Effects/fx_land_puff", 110f);
        }

        /// <summary>Send a captured pawn flying back to its yard.</summary>
        public IEnumerator AnimateCapture(PlayerColor color, int pawn)
        {
            var view = _pawns[(color, pawn)];
            Burst(view.Root.anchoredPosition, "Art/Effects/fx_capture_pow", 260f, 0.8f);
            yield return view.FlyHome(YardPos(color, pawn), 0.55f);
        }

        /// <summary>A short-lived effect sprite on the board, kept upright.</summary>
        public void Burst(Vector2 boardPos, string art, float size, float life = 0.5f)
        {
            var img = Ui.Art(_fxLayer, art, "Burst");
            img.rectTransform.anchoredPosition = boardPos;
            img.rectTransform.localEulerAngles = new Vector3(0, 0, -Angle);
            var sprite = img.sprite;
            var aspect = sprite != null ? sprite.rect.height / sprite.rect.width : 1f;
            img.rectTransform.sizeDelta = new Vector2(size, size * aspect);
            var group = img.gameObject.GetOrAdd<CanvasGroup>();
            Tween.Scale(img.transform, Vector3.one * 0.4f, Vector3.one, life * 0.5f, Ease.OutBack);
            Tween.Delay(life * 0.5f, () =>
            {
                if (img == null) return;
                Tween.Fade(group, 0f, life * 0.5f, Ease.Linear, () => { if (img != null) UnityEngine.Object.Destroy(img.gameObject); });
            });
        }
    }
}
