from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "img"
OUTPUT = ROOT / "website" / "assets"
NAMES = [
    "Achievement",
    "At-Laptp",
    "Happy",
    "Hiii-doing",
    "Pointing-thumb",
    "Reading",
    "Running",
    "SweepMail-logo",
    "Teaching",
    "Thinking",
    "Yoga",
]


def optimize(name: str) -> None:
    source = SOURCE / f"{name}.png"
    destination = OUTPUT / f"{name}.webp"
    with Image.open(source) as image:
        image = remove_edge_background(image)
        maximum = 900 if name == "SweepMail-logo" else 1100
        image.thumbnail((maximum, maximum), Image.Resampling.LANCZOS)
        image.save(destination, "WEBP", quality=84, method=6, lossless=False)


def remove_edge_background(image: Image.Image) -> Image.Image:
    if image.mode == "RGBA" and image.getextrema()[3][0] < 255:
        return image.convert("RGBA")

    rgb = image.convert("RGB")
    pixels = np.asarray(rgb)
    brightest = pixels.max(axis=2)
    darkest = pixels.min(axis=2)
    light_neutral = (darkest >= 214) & ((brightest - darkest) <= 22)
    seeds = np.zeros(light_neutral.shape, dtype=bool)
    seeds[0, :] = light_neutral[0, :]
    seeds[-1, :] = light_neutral[-1, :]
    seeds[:, 0] = light_neutral[:, 0]
    seeds[:, -1] = light_neutral[:, -1]
    background = ndimage.binary_propagation(seeds, mask=light_neutral)
    alpha = Image.fromarray(np.where(background, 0, 255).astype(np.uint8), mode="L")
    alpha = alpha.filter(ImageFilter.GaussianBlur(0.55))
    rgba = rgb.convert("RGBA")
    rgba.putalpha(alpha)
    return rgba


OUTPUT.mkdir(parents=True, exist_ok=True)
for asset_name in NAMES:
    optimize(asset_name)
