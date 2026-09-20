#!/usr/bin/env python3

from argparse import ArgumentParser
from pathlib import Path

from fontTools.ttLib import TTFont


GLYPH_CODEPOINT = 0xE0B1
DEFAULT_SCALE = 0.76


def main():
    parser = ArgumentParser(
        description=(
            "Create a FiraCode Nerd Font Mono variant with the "
            "Powerline separator U+E0B1 shortened vertically."
        )
    )

    parser.add_argument(
        "source",
        type=Path,
        help="Path to FiraCodeNerdFontMono-Regular.ttf",
    )

    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=Path("FiraCodeNerdFontMonoShort76-Regular.ttf"),
        help="Output font path",
    )

    parser.add_argument(
        "--scale",
        type=float,
        default=DEFAULT_SCALE,
        help="Vertical scale for U+E0B1. Default: 0.76",
    )

    args = parser.parse_args()

    if not args.source.is_file():
        raise SystemExit(f"Source font not found: {args.source}")

    if not 0 < args.scale <= 1:
        raise SystemExit("--scale must be greater than 0 and no more than 1")

    percent = round(args.scale * 100)
    family = f"FiraCode Nerd Font Mono Short{percent}"
    postscript = f"FiraCodeNerdFontMonoShort{percent}-Regular"

    font = TTFont(args.source)

    cmap = font.getBestCmap()

    if GLYPH_CODEPOINT not in cmap:
        raise SystemExit("U+E0B1 was not found in the source font")

    glyph_name = cmap[GLYPH_CODEPOINT]
    glyf = font["glyf"]
    glyph = glyf[glyph_name]

    glyph.removeHinting()
    glyph.recalcBounds(glyf)

    original_min = glyph.yMin
    original_max = glyph.yMax
    original_height = original_max - original_min

    center = (original_min + original_max) / 2

    for i, (x, y) in enumerate(glyph.coordinates):
        glyph.coordinates[i] = (
            x,
            round(center + (y - center) * args.scale),
        )

    glyph.recalcBounds(glyf)

    new_height = glyph.yMax - glyph.yMin

    names = {
        1: family,
        2: "Regular",
        3: f"{family} Regular",
        4: f"{family} Regular",
        6: postscript,
        16: family,
        17: "Regular",
    }

    for name_id, value in names.items():
        for record in list(font["name"].names):
            if record.nameID == name_id:
                font["name"].setName(
                    value,
                    name_id,
                    record.platformID,
                    record.platEncID,
                    record.langID,
                )

    args.output.parent.mkdir(parents=True, exist_ok=True)
    font.save(args.output)

    print(f"Source:       {args.source}")
    print(f"Output:       {args.output}")
    print("Glyph:        U+E0B1  ")
    print(f"Scale:        {args.scale:.2f} ({percent}%)")
    print(f"Old height:   {original_height}")
    print(f"New height:   {new_height}")
    print(f"Font family:  {family}")


if __name__ == "__main__":
    main()
