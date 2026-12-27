import re
from datetime import date, datetime, time
from decimal import Decimal
from typing import Annotated, Literal, get_args
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from pydantic import (
    AfterValidator,
    AnyHttpUrl,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    TypeAdapter,
    ValidationError,
    field_validator,
    model_validator,
)

from app.trip_photos import PhotoId

ItemType = Literal[
    "flight",
    "train_bus",
    "transfer",
    "hotel",
    "excursion",
    "activity",
    "rental",
    "insurance",
    "meal",
    "other",
]
ItemSubtype = Literal[
    "bus", "train", "taxi", "car", "walk", "rental", "water", "ferry", "restaurant", "cafe", "bar",
    "street_food", "excursion", "activity", "insurance", "sim", "communication",
    "visa_fee", "service_fee", "other",
]
SUBTYPES_BY_TYPE: dict[str, set[str]] = {
    "train_bus": {"bus", "train", "other"},
    "transfer": {"bus", "train", "taxi", "car", "walk", "rental", "water", "ferry", "other"},
    "rental": {"bus", "train", "taxi", "rental", "water", "other"},
    "meal": {"restaurant", "cafe", "bar", "street_food", "other"},
    "excursion": {"excursion", "activity", "other"},
    "activity": {"excursion", "activity", "other"},
    "insurance": {"insurance", "other"},
    "other": {"insurance", "sim", "communication", "visa_fee", "service_fee", "other"},
}
CalculationMode = Literal[
    "per_person", "fixed", "capacity", "hotel", "per_day", "per_person_per_day", "manual"
]
PricingMode = Literal["markup", "target_margin"]
TripStatus = Literal["draft", "ready", "archived"]
Category = Literal["transport", "accommodation", "activities", "other"]
ClientColor = Literal["navy", "forest", "clay", "plum", "sand", "cream"]
ClientIcon = Literal["pin", "bed", "train", "meal", "museum", "walk", "sun", "camera"]
WORK_COLLECTIONS = ("notes", "tasks", "contacts")


def decimal_input(value):
    if isinstance(value, (float, bool)):
        raise ValueError("Передайте денежное значение строкой, например 100.00")
    return value


Money = Annotated[
    Decimal,
    BeforeValidator(decimal_input),
    Field(
        ge=0,
        le=Decimal("999999999999999999.99"),
        max_digits=20,
        decimal_places=2,
        allow_inf_nan=False,
    ),
]
UnitPrice = Annotated[
    Decimal,
    BeforeValidator(decimal_input),
    Field(ge=0, le=Decimal("999999999999"), max_digits=20, decimal_places=2, allow_inf_nan=False),
]
Rate = Annotated[
    Decimal,
    BeforeValidator(decimal_input),
    Field(gt=0, le=Decimal("1000000"), max_digits=20, decimal_places=8, allow_inf_nan=False),
]
Quantity = Annotated[
    Decimal,
    BeforeValidator(decimal_input),
    Field(gt=0, le=Decimal("10000"), max_digits=14, decimal_places=4, allow_inf_nan=False),
]
Percent = Annotated[
    Decimal,
    BeforeValidator(decimal_input),
    Field(ge=0, le=Decimal("10000"), max_digits=10, decimal_places=4, allow_inf_nan=False),
]
Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
People = Annotated[int, Field(strict=True, gt=0, le=10000)]
Note = Annotated[str, Field(max_length=10000)]
Title = Annotated[str, Field(min_length=1, max_length=200)]

HTML_MARKUP = re.compile(r"<\s*(?:/?[a-z][^<>]*|![^<>]*|\?[^<>]*)>", re.IGNORECASE)
EMBEDDED_DATA = re.compile(r"\bdata:[^,\s]*;base64\s*,", re.IGNORECASE)


def plain_text(value: str) -> str:
    if "\x00" in value or HTML_MARKUP.search(value) or EMBEDDED_DATA.search(value):
        raise ValueError("Используйте обычный текст без HTML и встроенных файлов")
    return value


def nonblank_text(value: str) -> str:
    if not value.strip():
        raise ValueError("Введите текст")
    return value


PlainText = Annotated[str, AfterValidator(plain_text)]
NonBlankText = Annotated[PlainText, AfterValidator(nonblank_text)]
ClientTitle = Annotated[NonBlankText, Field(max_length=200)]
ClientText = Annotated[PlainText, Field(max_length=10000)]

# ISO 3166-1 alpha-2, shared by the trip and geocoding API boundaries.
COUNTRY_CODES = frozenset("""
AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ
BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM
DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS
GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN
KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP
MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL
PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST
SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG
VI VN VU WF WS YE YT ZA ZM ZW
""".split())


def country_code(value):
    if not isinstance(value, str) or value not in COUNTRY_CODES:
        raise ValueError("Выберите страну по коду ISO alpha-2")
    return value


CountryCode = Annotated[str, BeforeValidator(country_code)]


class DTO(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class UserInfo(DTO):
    id: UUID
    login: str


class LoginInput(DTO):
    login: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=1, max_length=1024)


class PasswordChangeInput(DTO):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=12, max_length=1024)


TravelMode = Literal["drive", "walk", "transit"]


class MapPlace(DTO):
    name: str = Field(min_length=1, max_length=200)
    address: str = Field(max_length=500)
    country_code: CountryCode | None = Field(default=None, exclude_if=lambda value: value is None)
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False, strict=True)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False, strict=True)
    provider: Literal["geoapify", "manual", "google_link"]
    provider_place_id: str | None = Field(default=None, max_length=300)
    source_url: str | None = Field(default=None, max_length=2000)

    @field_validator("name", "address", "provider_place_id", "source_url")
    @classmethod
    def no_null_characters(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("Текст места содержит недопустимый символ")
        return value

    @field_validator("name")
    @classmethod
    def nonempty_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Введите название места")
        return value

    @field_validator("source_url")
    @classmethod
    def valid_source_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            parsed = TypeAdapter(AnyHttpUrl).validate_python(value)
        except ValidationError:
            raise ValueError("Введите полную ссылку http:// или https:// с адресом сайта") from None
        parts = urlsplit(value)
        if (
            not parts.netloc or not parts.hostname or any(char.isspace() for char in value)
            or parsed.username or parsed.password
        ):
            raise ValueError("Введите полную ссылку http:// или https:// с адресом сайта")
        return value


class MapLegMode(DTO):
    from_key: str = Field(max_length=47)
    to_key: str = Field(max_length=47)
    mode: TravelMode

    @field_validator("from_key", "to_key")
    @classmethod
    def valid_node_key(cls, value: str) -> str:
        if value in {"day:start", "day:end"}:
            return value
        parts = value.split(":")
        if len(parts) == 3 and parts[0] == "item" and parts[2] in {"start", "end"}:
            try:
                return f"item:{UUID(parts[1])}:{parts[2]}"
            except ValueError:
                pass
        raise ValueError("Выберите точку дня или события")

    @model_validator(mode="after")
    def distinct_nodes(self):
        if self.from_key == self.to_key:
            raise ValueError("Начало и конец участка должны различаться")
        return self


class DayInput(DTO):
    id: UUID = Field(default_factory=uuid4)
    date: date
    photo_id: PhotoId | None = None
    country: str = Field(default="", max_length=120)
    city: str = Field(default="", max_length=120)
    place: str = Field(default="", max_length=200)
    title: str = Field(default="", max_length=200)
    client_title: ClientTitle | None = None
    status: str = Field(default="", max_length=200)
    internal_note: Note = ""
    client_note: Note = ""
    map_start: MapPlace | None = None
    map_end: MapPlace | None = None
    map_leg_modes: list[MapLegMode] = Field(default_factory=list, max_length=20002)

    @model_validator(mode="after")
    def unique_map_legs(self):
        pairs = [(leg.from_key, leg.to_key) for leg in self.map_leg_modes]
        if len(pairs) != len(set(pairs)):
            raise ValueError("Способ передвижения для участка не должен повторяться")
        return self


class AutoTransfer(MapLegMode):
    mode: Literal["drive", "walk"]
    duration_seconds: int = Field(ge=0, strict=True)
    source_signature: str = Field(max_length=2000)

    @field_validator("source_signature")
    @classmethod
    def valid_signature(cls, value):
        if "\x00" in value:
            raise ValueError("Подпись маршрута содержит недопустимый символ")
        return value


def validate_external_url(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    try:
        parsed = TypeAdapter(AnyHttpUrl).validate_python(value)
    except ValidationError:
        raise ValueError("Введите полную ссылку http:// или https:// с адресом сайта") from None
    parts = urlsplit(value)
    if (
        not parts.netloc
        or not parts.hostname
        or "\x00" in value
        or any(char.isspace() for char in value)
        or parsed.username
        or parsed.password
    ):
        raise ValueError("Введите полную ссылку http:// или https:// с адресом сайта")
    return value


class EventStage(DTO):
    id: UUID = Field(default_factory=uuid4)
    title: Title
    start_time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end_time: str | None = Field(default=None, pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    notes: Note = ""
    location: str = Field(default="", max_length=200, exclude_if=lambda value: value == "")
    address: str = Field(default="", max_length=500, exclude_if=lambda value: value == "")
    map_url: str | None = Field(
        default=None, max_length=2048, exclude_if=lambda value: value is None
    )

    @field_validator("location", "address")
    @classmethod
    def valid_place_text(cls, value: str) -> str:
        if "\x00" in value:
            raise ValueError("Текст места содержит недопустимый символ")
        return value

    @field_validator("map_url")
    @classmethod
    def valid_map_url(cls, value: str | None) -> str | None:
        return validate_external_url(value)


class ItemInput(DTO):
    id: UUID = Field(default_factory=uuid4)
    day_id: UUID | None = None
    end_day_id: UUID | None = None
    position: int = Field(default=0, ge=0, le=10000, strict=True)
    type: ItemType
    subtype: ItemSubtype | None = None
    airport_before_minutes: int = Field(default=180, ge=0, le=1440, strict=True)
    airport_after_minutes: int = Field(default=60, ge=0, le=1440, strict=True)
    departure_country_code: CountryCode | None = None
    departure_city: str = Field(default="", max_length=120)
    arrival_country_code: CountryCode | None = None
    arrival_city: str = Field(default="", max_length=120)
    departure_label: str = Field(default="", max_length=200)
    arrival_label: str = Field(default="", max_length=200)
    auto_transfer: AutoTransfer | None = None
    price_pending: bool = False
    calculation_mode: CalculationMode
    title: Title
    description: Note = ""
    client_title: ClientTitle | None = None
    client_description: ClientText | None = None
    client_meeting_instructions: ClientText | None = None
    client_icon: ClientIcon | None = None
    client_icon_color: ClientColor | None = None
    client_text_color: ClientColor | None = None
    stages: list[EventStage] = Field(default_factory=list, max_length=100)
    location: str = Field(default="", max_length=200)
    map_place: MapPlace | None = None
    map_end_place: MapPlace | None = None
    start_time: time | None = None
    end_time: time | None = None
    departure_utc_offset_minutes: int | None = Field(default=None, ge=-840, le=840, strict=True)
    arrival_utc_offset_minutes: int | None = Field(default=None, ge=-840, le=840, strict=True)
    external_url: str | None = Field(default=None, max_length=2048)
    map_url: str | None = Field(default=None, max_length=2048)
    booking_url: str | None = Field(default=None, max_length=2048)
    publish_external_url: bool = Field(default=False, strict=True)
    internal_note: Note = ""
    client_note: Note = ""
    included: bool = True
    currency: Currency
    unit_price: UnitPrice = Decimal(0)
    quantity: Quantity = Decimal(1)
    participants_override: People | None = None
    capacity: People | None = None
    rooms_override: People | None = None
    duration_days: int = Field(default=1, gt=0, le=3660, strict=True)
    check_in: date | None = None
    check_out: date | None = None
    check_in_time: time | None = None
    check_out_time: time | None = None

    @field_validator("unit_price", mode="before")
    @classmethod
    def empty_price_is_zero(cls, value):
        return Decimal(0) if value == "" else value

    @field_validator("start_time", "end_time", "check_in_time", "check_out_time")
    @classmethod
    def local_clock_without_timezone(cls, value: time | None) -> time | None:
        if value is not None and value.tzinfo is not None:
            raise ValueError(
                "Укажите местное время без часового пояса; смещение задаётся в отдельных полях UTC"
            )
        return value

    @model_validator(mode="after")
    def valid_transport_offsets(self):
        departure, arrival = self.departure_utc_offset_minutes, self.arrival_utc_offset_minutes
        if (departure is None) != (arrival is None):
            raise ValueError("Укажите оба смещения UTC на даты отправления и прибытия")
        if departure is not None and self.type not in {"flight", "train_bus", "transfer"}:
            raise ValueError("Смещения UTC доступны только для переездов")
        return self

    @model_validator(mode="after")
    def valid_subtype(self):
        if self.subtype is not None and self.subtype not in SUBTYPES_BY_TYPE.get(self.type, set()):
            raise ValueError("Выберите допустимый подвид для категории пункта")
        return self

    @model_validator(mode="after")
    def pending_price_excluded(self):
        if self.price_pending and self.included:
            raise ValueError("Укажите стоимость перед включением пункта в смету")
        return self

    @field_validator("departure_city", "arrival_city", "departure_label", "arrival_label")
    @classmethod
    def valid_city(cls, value):
        if "\x00" in value:
            raise ValueError("Название города содержит недопустимый символ")
        return value

    @field_validator("external_url", "map_url", "booking_url")
    @classmethod
    def valid_external_url(cls, value: str | None) -> str | None:
        return validate_external_url(value)


class CurrencyRateInput(DTO):
    currency: Currency
    rate: Rate


class TripNoteInput(DTO):
    id: UUID
    text: NonBlankText = Field(max_length=8000)


class TripTaskInput(DTO):
    id: UUID
    text: NonBlankText = Field(max_length=300)
    done: bool = Field(strict=True)


class TripContactInput(DTO):
    id: UUID
    name: NonBlankText = Field(max_length=120)
    role: PlainText = Field(max_length=120)
    details: PlainText = Field(max_length=300)


class TripCreate(DTO):
    internal_title: Title
    cover_photo_id: PhotoId | None = None
    client_title: str = Field(default="", max_length=200)
    start_date: date
    end_date: date
    participants: People
    base_currency: Currency = "RUB"
    internal_note: Note = ""
    client_note: Note = ""
    client_intro_color: ClientColor | None = None
    client_background: ClientColor | None = None
    status: TripStatus = "draft"
    pricing_mode: PricingMode = "markup"
    pricing_percent: Percent = Decimal(0)

    @model_validator(mode="after")
    def validate_trip_fields(self):
        if self.start_date > self.end_date:
            raise ValueError("Дата окончания должна быть не раньше даты начала")
        if (self.end_date - self.start_date).days > 3659:
            raise ValueError("Поездка не может длиться больше 3660 дней")
        if self.pricing_mode == "target_margin" and self.pricing_percent >= 100:
            raise ValueError("Целевая маржинальность должна быть меньше 100%")
        return self


class TripInput(TripCreate):
    days: list[DayInput] = Field(default_factory=list, max_length=3660)
    items: list[ItemInput] = Field(default_factory=list, max_length=10000)
    rates: list[CurrencyRateInput] = Field(default_factory=list, max_length=1000)
    notes: list[TripNoteInput] = Field(default_factory=list, max_length=60)
    tasks: list[TripTaskInput] = Field(default_factory=list, max_length=60)
    contacts: list[TripContactInput] = Field(default_factory=list, max_length=40)

    @model_validator(mode="after")
    def unique_work_entry_ids(self):
        ids = [entry.id for name in WORK_COLLECTIONS for entry in getattr(self, name)]
        if len(ids) != len(set(ids)):
            raise ValueError("Идентификаторы заметок, задач и контактов не должны повторяться")
        return self


class ReimportLineage(DTO):
    trip_id: UUID
    snapshot_id: UUID


class TripExchange(DTO):
    format: Literal["travel-club-trip"]
    version: Literal[1, 2]
    trip: TripInput
    photos: dict[str, str] = Field(default_factory=dict, max_length=3660)
    reimport: ReimportLineage | None = None


class TripUpdate(TripInput):
    shift_program_days: int | None = Field(default=None, strict=True, ge=-3652058, le=3652058)
    validate_event_schedule: bool = Field(default=False, strict=True)
    version: int = Field(gt=0, strict=True)


class TripRevisionInfo(DTO):
    id: UUID
    trip_version: int
    created_at: datetime
    created_by: UUID | None
    author: str | None


class TripRestoreRequest(DTO):
    expected_version: int = Field(gt=0, strict=True)
    confirm_date_removal: bool = Field(default=False, strict=True)


class ItemCalculation(DTO):
    id: UUID
    original_amount: Money
    rate_used: Rate
    normalized_amount: Money


class DayCalculation(DTO):
    day_id: UUID
    date: date
    groups: dict[Category, Money]
    total: Money

    @model_validator(mode="after")
    def complete_groups(self):
        if set(self.groups) != set(get_args(Category)):
            raise ValueError("Дневная смета должна содержать все группы расходов")
        return self


class Calculation(DTO):
    items: list[ItemCalculation]
    days: list[DayCalculation]
    by_type: dict[ItemType, Money]
    general_total: Money
    cost_total: Money
    cost_per_person: Money
    client_price: Money
    profit: Money
    actual_margin_percent: Percent

    @model_validator(mode="after")
    def complete_types(self):
        if set(self.by_type) != set(get_args(ItemType)):
            raise ValueError("Смета должна содержать все типы расходов")
        return self


class ItemDocument(ItemInput):
    original_amount: Money
    rate_used: Rate
    normalized_amount: Money


class TripDocument(TripInput):
    id: UUID
    version: int
    created_by: UUID
    created_at: datetime
    updated_at: datetime
    items: list[ItemDocument]
    calculation: Calculation
    unapplied_import_id: UUID | None = None


class TripSummary(DTO):
    id: UUID
    internal_title: str
    start_date: date
    end_date: date
    participants: int
    base_currency: Currency
    status: TripStatus
    countries: list[str]
    cities: list[str]
    cost_total: Money
    client_price: Money
    estimate_incomplete: bool = False
    updated_at: datetime
    version: int


class PreviewItem(DTO):
    stages: list[EventStage] = Field(default_factory=list)
    id: UUID
    type: ItemType
    subtype: ItemSubtype | None
    title: str
    description: str
    location: str
    start_time: time | None
    end_time: time | None
    departure_utc_offset_minutes: int | None = None
    arrival_utc_offset_minutes: int | None = None
    client_note: str


class PreviewDay(DTO):
    id: UUID
    date: date
    country: str
    city: str
    place: str
    title: str
    client_note: str
    items: list[PreviewItem]


class ClientPreview(DTO):
    id: UUID
    client_title: str
    start_date: date
    end_date: date
    participants: int
    client_note: str
    days: list[PreviewDay]
    general_items: list[PreviewItem]
