using RoyalLudo.Core;
using UnityEngine;

namespace RoyalLudo.UI
{
    /// <summary>Palette and type from the Figma style guide.</summary>
    public static class Theme
    {
        public const float StageWidth = 1080f;
        public const float StageHeight = 1440f;

        public static readonly Color Red = Hex("E53935");
        public static readonly Color Green = Hex("43A047");
        public static readonly Color Yellow = Hex("FDD835");
        public static readonly Color Blue = Hex("1E88E5");

        public static readonly Color TealTop = Hex("0E4D4F");
        public static readonly Color TealBottom = Hex("0A3A3C");
        public static readonly Color TealDeep = Hex("072A2B");
        public static readonly Color GoldLight = Hex("F5C542");
        public static readonly Color GoldDark = Hex("B8862B");
        public static readonly Color Ivory = Hex("FFF6E0");
        public static readonly Color CrimsonTop = Hex("C8102E");
        public static readonly Color CrimsonBottom = Hex("8E0B21");
        public static readonly Color Ink = Hex("3A2410");
        public static readonly Color Shadow = new Color(0f, 0f, 0f, 0.35f);
        public static readonly Color Dim = new Color(0.02f, 0.06f, 0.07f, 0.72f);

        public static readonly ButtonStyle Primary = new ButtonStyle(FrameStyle.Green, Hex("3CC23C"), Hex("1E8E1E"), Hex("145F14"));
        public static readonly ButtonStyle Danger = new ButtonStyle(FrameStyle.Danger, Hex("E8413B"), Hex("A8201C"), Hex("6E1411"));
        public static readonly ButtonStyle Accent = new ButtonStyle(FrameStyle.Purple, Hex("9B4DFF"), Hex("5E22C2"), Hex("3B1480"));
        public static readonly ButtonStyle Info = new ButtonStyle(FrameStyle.Blue, Hex("2F8CFF"), Hex("1752C9"), Hex("0E3585"));
        public static readonly ButtonStyle IvoryButton = new ButtonStyle(FrameStyle.Ivory, Hex("FFF6E0"), Hex("EDCA90"), Hex("482611"));
        public static readonly ButtonStyle Gold = new ButtonStyle(FrameStyle.Gold, Hex("FFD966"), Hex("E0A526"), Hex("8F6512"));
        public static readonly ButtonStyle Teal = new ButtonStyle(FrameStyle.Teal, Hex("0E4D4F"), Hex("063337"), Hex("052526"));

        /// <summary>Dark brown text used on cream and gold surfaces.</summary>
        public static readonly Color Brown = Hex("482611");

        public static Color ForPlayer(PlayerColor c) => c switch
        {
            PlayerColor.Red => Red,
            PlayerColor.Green => Green,
            PlayerColor.Yellow => Yellow,
            _ => Blue,
        };

        public static string PlayerName(PlayerColor c) => c.ToString();

        public static string ColorKey(PlayerColor c) => c.ToString().ToLowerInvariant();

        public static Color Hex(string hex)
        {
            ColorUtility.TryParseHtmlString("#" + hex, out var c);
            return c;
        }

        public static Color WithAlpha(this Color c, float a) => new Color(c.r, c.g, c.b, a);
    }

    public readonly struct ButtonStyle
    {
        public readonly FrameStyle Frame;
        public readonly Color Top;
        public readonly Color Bottom;
        public readonly Color Lip;

        public ButtonStyle(FrameStyle frame, Color top, Color bottom, Color lip)
        {
            Frame = frame;
            Top = top;
            Bottom = bottom;
            Lip = lip;
        }
    }
}
