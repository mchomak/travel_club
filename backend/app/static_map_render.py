"""Build one bounded Geoapify request and return a lossless PNG for storage."""

import math
from io import BytesIO
from time import monotonic

import httpx
from PIL import Image

from app.config import get_settings

WIDTH, HEIGHT = 800, 600
STYLE = "positron"
RENDER_VERSION = 2
MAX_STOPS = 12
MAX_PNG = 1024 * 1024
MAX_RESPONSE = 4 * MAX_PNG
SETTINGS = {
    "style": STYLE, "width": WIDTH, "height": HEIGHT, "format": "png",
    "attribution": "default",
}


class MapFailure(Exception):
    """Only fixed operator-facing messages may cross the provider boundary."""


def viewport(coordinates):
    xs = [(lon + 180) / 360 for lon, _ in coordinates]
    if any(abs(lat) > 85 for _, lat in coordinates) or max(xs) - min(xs) > 0.5:
        raise MapFailure("Карта пересекает антимеридиан или полярную область. Уточните остановки.")
    ys = [(1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 for _, lat in coordinates]
    # Web Mercator (512 px world at zoom zero). Leave room for pins and attribution.
    zoom = min(
        11, math.log2((WIDTH - 160) / (512 * max(max(xs) - min(xs), 1e-9))),
        math.log2((HEIGHT - 160) / (512 * max(max(ys) - min(ys), 1e-9))),
    )
    if zoom < 1:
        raise MapFailure("Для этих остановок нужен слишком мелкий масштаб. Уточните выбор мест.")
    lon = (max(xs) + min(xs)) * 180 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - max(ys) - min(ys)))))
    return {"center": f"lonlat:{lon:.7f},{lat:.7f}", "zoom": round(zoom, 3)}


def map_params(points):
    if not 1 <= len(points) <= MAX_STOPS:
        raise MapFailure("Выберите от 1 до 12 обзорных остановок.")
    visits = {}
    for index, point in enumerate(points, start=1):
        lon, lat = point["longitude"], point["latitude"]
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise MapFailure("Проверьте координаты остановок.")
        visits.setdefault((lon, lat), []).append(str(index))
    markers = []
    for (lon, lat), numbers in visits.items():
        label = "/".join(numbers)
        if len(label) > 8:
            raise MapFailure("Слишком много совпадающих остановок для читаемой подписи.")
        size = max(36, 12 + len(label) * 9)
        markers.append(f"lonlat:{lon:.7f},{lat:.7f};type:circle;color:#184970;size:{size};"
                       f"text:{label};contentsize:16;contentcolor:#ffffff;whitecircle:no;shadow:no")
    return {**SETTINGS, **viewport(visits), "marker": "|".join(markers)}


def fetch_png(params):
    key = get_settings().geoapify_api_key.get_secret_value().strip()
    if not key:
        raise MapFailure("На сервере не настроен ключ Geoapify.")
    url = httpx.URL("https://maps.geoapify.com/v1/staticmap", params={**params, "apiKey": key})
    if len(str(url)) > 2048:
        raise MapFailure("Слишком длинный запрос карты. Сократите список остановок.")
    try:
        deadline = monotonic() + 15
        with httpx.Client(timeout=httpx.Timeout(8, connect=3), trust_env=False) as client:
            with client.stream("GET", url, headers={"Accept-Encoding": "identity"}) as response:
                if response.status_code in (401, 403):
                    raise MapFailure("Geoapify отклонил ключ или IP-адрес сервера.")
                if response.status_code == 429:
                    raise MapFailure("Исчерпан лимит Geoapify. Повторите попытку позже.")
                if not response.is_success:
                    raise MapFailure("Geoapify временно недоступен. Повторите попытку позже.")
                if (response.headers.get("content-type", "").partition(";")[0].lower()
                        != "image/png" or response.headers.get("content-encoding", "identity")
                        != "identity"):
                    raise MapFailure("Geoapify вернул некорректное изображение.")
                result = bytearray()
                for chunk in response.iter_raw():
                    if monotonic() > deadline:
                        raise MapFailure("Истекло время ожидания Geoapify.")
                    if len(result) + len(chunk) > MAX_RESPONSE:
                        raise MapFailure("Ответ Geoapify превышает допустимый размер.")
                    result.extend(chunk)
                return bytes(result)
    except httpx.TimeoutException:
        raise MapFailure("Истекло время ожидания Geoapify.") from None
    except httpx.HTTPError:
        raise MapFailure("Geoapify временно недоступен. Повторите попытку позже.") from None


def optimize_png(raw):
    try:
        if len(raw) > MAX_RESPONSE or not raw.endswith(b"IEND\xaeB`\x82"):
            raise ValueError
        with Image.open(BytesIO(raw), formats=["PNG"]) as probe:
            if probe.size != (WIDTH, HEIGHT) or probe.is_animated:
                raise ValueError
            probe.verify()
        with Image.open(BytesIO(raw), formats=["PNG"]) as image:
            image.load()
            out = BytesIO()
            image.save(out, format="PNG", optimize=True)
            result = min((raw, out.getvalue()), key=len)
    except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
        raise MapFailure("Geoapify вернул некорректное изображение.") from None
    if len(result) > MAX_PNG:
        raise MapFailure("Карта превышает 1 МиБ после оптимизации.")
    return result
