from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

MONEY = Numeric(20, 2)
RATE = Numeric(20, 8)


class User(Base):
    __tablename__ = "users"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    login: Mapped[str] = mapped_column(String(120), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    token_digest: Mapped[str] = mapped_column(String(64), unique=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class LoginAttempt(Base):
    __tablename__ = "login_attempts"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    login: Mapped[str] = mapped_column(String(120))
    ip: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (
        Index("ix_attempt_login_time", "login", "created_at"),
        Index("ix_attempt_ip_time", "ip", "created_at"),
    )


class TripImportDraft(Base):
    """Original, still unapplied document; never substitutes values in a Trip."""

    __tablename__ = "trip_import_drafts"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    created_by: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    source: Mapped[str] = mapped_column(Text)
    original_source: Mapped[str] = mapped_column(Text)
    trip_id: Mapped[UUID | None] = mapped_column(ForeignKey("trips.id", ondelete="SET NULL"))
    unapplied: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    normalized: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    resolved: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (CheckConstraint("version > 0", name="import_draft_version"),)


class Trip(Base):
    __tablename__ = "trips"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    public_link_token: Mapped[str | None] = mapped_column(String(43), unique=True, deferred=True)
    internal_title: Mapped[str] = mapped_column(String(200))
    client_title: Mapped[str] = mapped_column(String(200), default="")
    cover_photo_id: Mapped[str | None] = mapped_column(String(80))
    start_date: Mapped[date]
    end_date: Mapped[date]
    participants: Mapped[int]
    base_currency: Mapped[str] = mapped_column(String(3))
    internal_note: Mapped[str] = mapped_column(Text, default="")
    client_note: Mapped[str] = mapped_column(Text, default="")
    client_intro_color: Mapped[str | None] = mapped_column(String(12))
    client_background: Mapped[str | None] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(20), default="draft")
    pricing_mode: Mapped[str] = mapped_column(String(20), default="markup")
    pricing_percent: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal(0))
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    version: Mapped[int] = mapped_column(Integer, default=1)
    cost_total: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))
    client_price: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))
    profit: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))
    days: Mapped[list["TripDay"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="TripDay.date"
    )
    items: Mapped[list["TripItem"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, foreign_keys="TripItem.trip_id"
    )
    rates: Mapped[list["TripCurrencyRate"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True
    )
    work_entries: Mapped[list["TripWorkEntry"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="TripWorkEntry.position"
    )
    __table_args__ = (
        CheckConstraint("start_date <= end_date", name="trip_dates"),
        CheckConstraint("participants > 0", name="trip_participants"),
        CheckConstraint("version > 0", name="trip_version"),
        CheckConstraint("status IN ('draft','ready','archived')", name="trip_status"),
        CheckConstraint("pricing_mode IN ('markup','target_margin')", name="trip_pricing_mode"),
        CheckConstraint(
            "pricing_percent >= 0 AND (pricing_mode <> 'target_margin' OR pricing_percent < 100)",
            name="trip_pricing_percent",
        ),
    )


class TripWorkEntry(Base):
    __tablename__ = "trip_work_entries"
    id: Mapped[UUID] = mapped_column(primary_key=True)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(8))
    position: Mapped[int]
    data: Mapped[dict] = mapped_column(JSONB)
    __table_args__ = (
        CheckConstraint("kind IN ('notes','tasks','contacts')", name="trip_work_entry_kind"),
        CheckConstraint("position >= 0", name="trip_work_entry_position"),
    )


class PublishedTrip(Base):
    __tablename__ = "trip_publications"
    trip_id: Mapped[UUID] = mapped_column(
        ForeignKey("trips.id", ondelete="CASCADE"), primary_key=True
    )
    source_version: Mapped[int] = mapped_column(Integer)
    media_revision: Mapped[UUID] = mapped_column(default=uuid4)
    published_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    published_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    document: Mapped[dict] = mapped_column(JSONB)
    photos: Mapped[list["PublishedTripPhoto"]] = relationship(cascade="all, delete-orphan")
    map_content: Mapped[bytes | None] = mapped_column(LargeBinary)


class PublishedTripPhoto(Base):
    __tablename__ = "trip_publication_photos"
    trip_id: Mapped[UUID] = mapped_column(
        ForeignKey("trip_publications.trip_id", ondelete="CASCADE"), primary_key=True
    )
    photo_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    content: Mapped[bytes] = mapped_column(LargeBinary)


class TripStaticMap(Base):
    __tablename__ = "trip_static_maps"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(12))
    day_id: Mapped[UUID | None]
    stops: Mapped[list] = mapped_column(JSONB, default=list)
    proof_key: Mapped[bytes] = mapped_column(LargeBinary)
    lease: Mapped[UUID | None]
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failed_hash: Mapped[str | None] = mapped_column(String(64))
    error: Mapped[str | None] = mapped_column(Text)
    input_hash: Mapped[str | None] = mapped_column(String(64))
    content: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    mime_type: Mapped[str | None] = mapped_column(String(30))
    width: Mapped[int | None]
    height: Mapped[int | None]
    size_bytes: Mapped[int | None]
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    render_version: Mapped[int | None]
    __table_args__ = (
        ForeignKeyConstraint(["trip_id", "day_id"], ["trip_days.trip_id", "trip_days.id"],
                             ondelete="CASCADE", name="fk_map_day_same_trip"),
        CheckConstraint("(kind = 'overview' AND day_id IS NULL) OR "
                        "(kind = 'day' AND day_id IS NOT NULL)", name="map_kind_scope"),
        Index("uq_static_map_overview", "trip_id", unique=True,
              postgresql_where=text("kind = 'overview'")),
        Index("uq_static_map_day", "trip_id", "day_id", unique=True,
              postgresql_where=text("kind = 'day'")),
    )


class TripRevision(Base):
    """Editable document at one committed version, optionally a PUT receipt."""

    __tablename__ = "trip_revisions"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    trip_version: Mapped[int]
    created_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    data: Mapped[dict] = mapped_column(JSONB)
    operation_id: Mapped[UUID | None]
    request_digest: Mapped[str | None] = mapped_column(String(64))
    __table_args__ = (
        CheckConstraint("trip_version > 0", name="trip_revision_version"),
        UniqueConstraint("trip_id", "trip_version", name="uq_trip_revision_version"),
        CheckConstraint(
            "(operation_id IS NULL AND request_digest IS NULL) OR "
            "(operation_id IS NOT NULL AND request_digest IS NOT NULL AND created_by IS NOT NULL)",
            name="trip_revision_receipt",
        ),
        Index("uq_trip_revision_operation", "trip_id", "created_by", "operation_id",
              unique=True, postgresql_where=text("operation_id IS NOT NULL")),
    )


class TripOperationReceipt(Base):
    """Durable idempotency marker, independent of detailed revision retention."""

    __tablename__ = "trip_operation_receipts"
    trip_id: Mapped[UUID] = mapped_column(
        ForeignKey("trips.id", ondelete="CASCADE"), primary_key=True
    )
    created_by: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), primary_key=True
    )
    operation_id: Mapped[UUID] = mapped_column(primary_key=True)
    trip_version: Mapped[int]
    request_digest: Mapped[str] = mapped_column(String(64))
    __table_args__ = (CheckConstraint("trip_version > 0", name="trip_operation_receipt_version"),)


class TripHistoryRetentionSchedule(Base):
    __tablename__ = "trip_history_retention_schedule"
    id: Mapped[int] = mapped_column(primary_key=True)
    last_completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("id = 1", name="trip_history_retention_singleton"),)


class TripRevisionSnapshot(Base):
    __tablename__ = "trip_revision_snapshots"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    trip_version: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(10))
    data: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (
        CheckConstraint("trip_version > 0", name="revision_snapshot_version"),
        CheckConstraint("kind IN ('export','backup')", name="revision_snapshot_kind"),
    )


class TripDay(Base):
    __tablename__ = "trip_days"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    date: Mapped[date]
    photo_id: Mapped[str | None] = mapped_column(String(80))
    country: Mapped[str] = mapped_column(String(120), default="")
    city: Mapped[str] = mapped_column(String(120), default="")
    place: Mapped[str] = mapped_column(String(200), default="")
    title: Mapped[str] = mapped_column(String(200), default="")
    client_title: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(200), default="")
    internal_note: Mapped[str] = mapped_column(Text, default="")
    client_note: Mapped[str] = mapped_column(Text, default="")
    map_start: Mapped[dict | None] = mapped_column(JSONB)
    map_end: Mapped[dict | None] = mapped_column(JSONB)
    map_leg_modes: Mapped[list[dict]] = mapped_column(JSONB, default=list, server_default="[]")
    __table_args__ = (
        UniqueConstraint("trip_id", "date", name="uq_day_date"),
        UniqueConstraint("trip_id", "id", name="uq_day_trip_id"),
    )


class TripItem(Base):
    __tablename__ = "trip_items"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    day_id: Mapped[UUID | None] = mapped_column(index=True)
    end_day_id: Mapped[UUID | None] = mapped_column(index=True)
    position: Mapped[int] = mapped_column(default=0)
    type: Mapped[str] = mapped_column(String(20))
    subtype: Mapped[str | None] = mapped_column(String(30))
    airport_before_minutes: Mapped[int] = mapped_column(default=180)
    airport_after_minutes: Mapped[int] = mapped_column(default=60)
    departure_country_code: Mapped[str | None] = mapped_column(String(2))
    departure_city: Mapped[str] = mapped_column(String(120), default="")
    arrival_country_code: Mapped[str | None] = mapped_column(String(2))
    arrival_city: Mapped[str] = mapped_column(String(120), default="")
    departure_label: Mapped[str] = mapped_column(String(200), default="")
    arrival_label: Mapped[str] = mapped_column(String(200), default="")
    auto_transfer: Mapped[dict | None] = mapped_column(JSONB)
    price_pending: Mapped[bool] = mapped_column(Boolean, default=False)
    calculation_mode: Mapped[str] = mapped_column(String(30))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    client_title: Mapped[str | None] = mapped_column(String(200))
    client_description: Mapped[str | None] = mapped_column(Text)
    client_meeting_instructions: Mapped[str | None] = mapped_column(Text)
    client_icon: Mapped[str | None] = mapped_column(String(12))
    client_icon_color: Mapped[str | None] = mapped_column(String(12))
    client_text_color: Mapped[str | None] = mapped_column(String(12))
    stages: Mapped[list] = mapped_column(JSONB, default=list, server_default="[]")
    location: Mapped[str] = mapped_column(String(200), default="")
    map_place: Mapped[dict | None] = mapped_column(JSONB)
    map_end_place: Mapped[dict | None] = mapped_column(JSONB)
    start_time: Mapped[time | None]
    end_time: Mapped[time | None]
    departure_utc_offset_minutes: Mapped[int | None]
    arrival_utc_offset_minutes: Mapped[int | None]
    external_url: Mapped[str | None] = mapped_column(String(2048))
    map_url: Mapped[str | None] = mapped_column(String(2048))
    booking_url: Mapped[str | None] = mapped_column(String(2048))
    publish_external_url: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    internal_note: Mapped[str] = mapped_column(Text, default="")
    client_note: Mapped[str] = mapped_column(Text, default="")
    included: Mapped[bool] = mapped_column(Boolean, default=True)
    currency: Mapped[str] = mapped_column(String(3))
    unit_price: Mapped[Decimal] = mapped_column(MONEY)
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 4), default=Decimal(1))
    participants_override: Mapped[int | None]
    capacity: Mapped[int | None]
    rooms_override: Mapped[int | None]
    duration_days: Mapped[int] = mapped_column(default=1)
    check_in: Mapped[date | None]
    check_out: Mapped[date | None]
    check_in_time: Mapped[time | None]
    check_out_time: Mapped[time | None]
    original_amount: Mapped[Decimal] = mapped_column(MONEY)
    rate_used: Mapped[Decimal] = mapped_column(RATE)
    normalized_amount: Mapped[Decimal] = mapped_column(MONEY)
    __table_args__ = (
        ForeignKeyConstraint(
            ["trip_id", "day_id"],
            ["trip_days.trip_id", "trip_days.id"],
            name="fk_item_day_same_trip",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["trip_id", "end_day_id"],
            ["trip_days.trip_id", "trip_days.id"],
            name="fk_item_end_day_same_trip",
            ondelete="CASCADE",
        ),
        CheckConstraint(
            "unit_price >= 0 AND quantity > 0 AND duration_days > 0", name="item_positive_inputs"
        ),
        CheckConstraint("capacity IS NULL OR capacity > 0", name="item_capacity"),
        CheckConstraint("rooms_override IS NULL OR rooms_override > 0", name="item_rooms"),
        CheckConstraint(
            "participants_override IS NULL OR participants_override > 0", name="item_people"
        ),
        CheckConstraint("position >= 0", name="item_position"),
        CheckConstraint("NOT (price_pending AND included)", name="item_pending_price_excluded"),
        CheckConstraint(
            "(departure_utc_offset_minutes IS NULL AND arrival_utc_offset_minutes IS NULL) OR "
            "(departure_utc_offset_minutes IS NOT NULL AND arrival_utc_offset_minutes IS NOT NULL "
            "AND departure_utc_offset_minutes BETWEEN -840 AND 840 "
            "AND arrival_utc_offset_minutes BETWEEN -840 AND 840 "
            "AND type IN ('flight','train_bus','transfer'))",
            name="item_transport_utc_offsets",
        ),
        CheckConstraint(
            "type IN ('flight','train_bus','transfer','hotel','excursion',"
            "'activity','rental','insurance','meal','other')",
            name="item_type",
        ),
        CheckConstraint(
            "airport_before_minutes BETWEEN 0 AND 1440 AND "
            "airport_after_minutes BETWEEN 0 AND 1440",
            name="item_airport_minutes",
        ),
        CheckConstraint(
            "calculation_mode IN ('per_person','fixed','capacity','hotel','per_day',"
            "'per_person_per_day','manual')",
            name="item_mode",
        ),
    )


class TripCurrencyRate(Base):
    __tablename__ = "trip_currency_rates"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    trip_id: Mapped[UUID] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), index=True)
    currency: Mapped[str] = mapped_column(String(3))
    rate: Mapped[Decimal] = mapped_column(RATE)
    __table_args__ = (
        UniqueConstraint("trip_id", "currency", name="uq_rate_currency"),
        CheckConstraint("rate > 0", name="rate_positive"),
    )


class ResearchRespondent(Base):
    __tablename__ = "research_respondents"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(200))
    age_range: Mapped[str | None] = mapped_column(String(80))
    city: Mapped[str] = mapped_column(String(160), default="")
    screening_answers: Mapped[dict] = mapped_column(JSONB, default=dict)
    research_goal: Mapped[str | None] = mapped_column(String(30))
    suggested_category: Mapped[str] = mapped_column(String(40))
    final_category: Mapped[str] = mapped_column(String(40))
    category_override: Mapped[bool] = mapped_column(Boolean, default=False)
    recommendation: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    interviews: Mapped[list["ResearchInterview"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="ResearchInterview.created_at"
    )
    __table_args__ = (
        CheckConstraint(
            "suggested_category IN ('trips_experienced','trips_beginner',"
            "'travel_design','travel_ready')",
            name="research_suggested_category",
        ),
        CheckConstraint(
            "final_category IN ('trips_experienced','trips_beginner',"
            "'travel_design','travel_ready')",
            name="research_final_category",
        ),
        CheckConstraint(
            "research_goal IS NULL OR research_goal IN ('trips','individual_services')",
            name="research_goal",
        ),
        Index("ix_research_respondents_created_at", "created_at"),
        Index("ix_research_respondents_updated_at", "updated_at"),
        Index("ix_research_respondents_final_category", "final_category"),
    )


class ResearchInterview(Base):
    __tablename__ = "research_interviews"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    respondent_id: Mapped[UUID] = mapped_column(
        ForeignKey("research_respondents.id", ondelete="CASCADE"), index=True
    )
    scenario_code: Mapped[str] = mapped_column(String(40))
    scenario_version: Mapped[str] = mapped_column(String(40))
    bank_version: Mapped[str] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(20), default="draft")
    question_snapshot: Mapped[list] = mapped_column(JSONB, default=list)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    answers: Mapped[list["ResearchAnswer"]] = relationship(
        cascade="all, delete-orphan", passive_deletes=True, order_by="ResearchAnswer.question_code"
    )
    __table_args__ = (
        CheckConstraint(
            "status IN ('draft','in_progress','completed')", name="research_interview_status"
        ),
        Index("ix_research_interviews_status", "status"),
        Index("ix_research_interviews_created_at", "created_at"),
        Index("ix_research_interviews_updated_at", "updated_at"),
    )


class ResearchAnswer(Base):
    __tablename__ = "research_answers"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    interview_id: Mapped[UUID] = mapped_column(
        ForeignKey("research_interviews.id", ondelete="CASCADE"), index=True
    )
    question_code: Mapped[str] = mapped_column(String(3))
    answer_text: Mapped[str] = mapped_column(Text, default="")
    revision: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    __table_args__ = (
        UniqueConstraint("interview_id", "question_code", name="uq_research_answer_question"),
        CheckConstraint("revision > 0", name="research_answer_revision"),
    )


class ResearchInterviewVersion(Base):
    __tablename__ = "research_interview_versions"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    interview_id: Mapped[UUID] = mapped_column(
        ForeignKey("research_interviews.id", ondelete="CASCADE")
    )
    version_number: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    __table_args__ = (
        UniqueConstraint("interview_id", "version_number", name="uq_research_interview_version"),
        CheckConstraint("version_number > 0", name="research_interview_version_number"),
    )
