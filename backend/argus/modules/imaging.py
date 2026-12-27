"""Análise de imagem em memória: o arquivo não é gravado nem enviado a terceiros."""

import hashlib
import io
import warnings

from PIL import ExifTags, Image, ImageDraw, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 60_000_000
FORMATS = ("JPEG", "PNG", "WEBP", "TIFF")
_EDITORS = ("photoshop", "gimp", "lightroom", "snapseed", "canva", "affinity", "pixelmator")


class ImageError(ValueError):
    pass


def _open(data: bytes) -> Image.Image:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            image = Image.open(io.BytesIO(data), formats=FORMATS)
            image.load()
            return image
    except (Image.DecompressionBombWarning, Image.DecompressionBombError) as exc:
        raise ImageError("A imagem tem pixels demais para ser processada.") from exc
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise ImageError("Arquivo não reconhecido. Use JPEG, PNG, WebP ou TIFF.") from exc


def _text(value) -> str:
    if isinstance(value, bytes):
        value = value.decode("utf-8", "replace")
    return str(value).replace("\x00", "").strip()[:200]


def _coordinate(values, ref, negative: str) -> float | None:
    try:
        d, m, s = (float(v) for v in values)
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    degrees = d + m / 60 + s / 3600
    if degrees != degrees or degrees > 180:
        return None
    return round(-degrees if _text(ref).upper() == negative else degrees, 6)


def _dhash(image: Image.Image) -> str:
    small = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    px = list(small.tobytes())
    bits = "".join("1" if px[r * 9 + c] > px[r * 9 + c + 1] else "0"
                   for r in range(8) for c in range(8))
    return f"{int(bits, 2):016x}"


def analyze(data: bytes) -> dict:
    image = _open(data)
    exif = image.getexif()
    tags = {ExifTags.TAGS.get(k, str(k)): v for k, v in exif.items()}
    tags |= {ExifTags.TAGS.get(k, str(k)): v for k, v in exif.get_ifd(ExifTags.IFD.Exif).items()}
    gps_raw = exif.get_ifd(ExifTags.IFD.GPSInfo)

    lat = _coordinate(gps_raw.get(2), gps_raw.get(1, "N"), "S")
    lon = _coordinate(gps_raw.get(4), gps_raw.get(3, "E"), "W")
    gps = {"lat": lat, "lon": lon} if lat is not None and lon is not None else None
    if gps and abs(gps["lat"]) > 90:
        gps = None

    wanted = {
        "Make": "Fabricante", "Model": "Modelo", "LensModel": "Lente", "Software": "Software",
        "DateTimeOriginal": "Capturada em", "DateTime": "Modificada em", "Artist": "Autor",
        "Copyright": "Direitos", "ExposureTime": "Exposição (s)", "FNumber": "Abertura f/",
        "ISOSpeedRatings": "ISO", "FocalLength": "Distância focal (mm)",
        "BodySerialNumber": "Nº de série da câmera",
    }
    metadata = {label: _text(tags[tag]) for tag, label in wanted.items() if tags.get(tag)}

    findings = []
    if gps:
        findings.append({"level": "warning", "text": "A imagem revela o local de captura."})
    if metadata.get("Nº de série da câmera"):
        findings.append({"level": "warning", "text": "O número de série identifica a câmera."})
    if any(e in metadata.get("Software", "").lower() for e in _EDITORS):
        findings.append({
            "level": "info", "text": f"Passou por um editor: {metadata['Software']}."
        })
    original, modified = metadata.get("Capturada em"), metadata.get("Modificada em")
    if original and modified and original != modified:
        findings.append({
            "level": "info", "text": "A data de modificação difere da data de captura."
        })
    if not metadata:
        findings.append({
            "level": "info",
            "text": "Sem metadados EXIF. É comum em capturas de tela e imagens de redes sociais.",
        })

    return {
        "format": image.format, "width": image.width, "height": image.height,
        "mode": image.mode, "size_bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(), "perceptual_hash": _dhash(image),
        "metadata": metadata, "gps": gps, "findings": findings,
    }


def sanitize(data: bytes) -> tuple[bytes, str]:
    """Recria a imagem só com os pixels, já na orientação correta."""
    image = _open(data)
    fmt = image.format or "PNG"
    upright = ImageOps.exif_transpose(image)
    if fmt == "JPEG" and upright.mode not in ("RGB", "L"):
        upright = upright.convert("RGB")
    elif upright.mode == "P":
        upright = upright.convert("RGBA")
    clean = Image.new(upright.mode, upright.size)
    clean.paste(upright)
    out = io.BytesIO()
    clean.save(out, format=fmt, **({"quality": 95} if fmt in ("JPEG", "WEBP") else {}))
    return out.getvalue(), fmt.lower()


def sample() -> bytes:
    """Imagem de exemplo com EXIF fictício."""
    image = Image.new("RGB", (960, 600), "#0c1420")
    draw = ImageDraw.Draw(image)
    for i in range(0, 960, 40):
        draw.line([(i, 0), (i, 600)], fill="#16263c")
    for i in range(0, 600, 40):
        draw.line([(0, i), (960, i)], fill="#16263c")
    draw.polygon([(0, 600), (260, 300), (430, 440), (640, 220), (960, 600)], fill="#1c4f8f")
    draw.ellipse([720, 80, 800, 160], fill="#7fb6ff")
    draw.text((24, 24), "ARGUS OS - IMAGEM DE DEMONSTRACAO", fill="#cfe3ff")
    exif = Image.Exif()
    exif[271], exif[272], exif[305] = "ARGUS (demo)", "SIM-1", "GIMP 2.10 (demo)"
    exif[306] = "2026:01:15 18:40:00"
    exif.get_ifd(ExifTags.IFD.Exif).update({36867: "2026:01:14 09:12:33", 34855: 200})
    exif.get_ifd(ExifTags.IFD.GPSInfo).update(
        {1: "S", 2: (22.0, 57.0, 6.0), 3: "W", 4: (43.0, 12.0, 38.0)}
    )
    out = io.BytesIO()
    image.save(out, "JPEG", exif=exif, quality=90)
    return out.getvalue()
