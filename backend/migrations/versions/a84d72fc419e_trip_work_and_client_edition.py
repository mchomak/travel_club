"""Trip work entries and optional client edition fields."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "a84d72fc419e"
down_revision = "f31a6c72bd04"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_work_entries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"), nullable=False,
        ),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("data", JSONB(), nullable=False),
        sa.CheckConstraint("kind IN ('notes','tasks','contacts')", name="trip_work_entry_kind"),
        sa.CheckConstraint("position >= 0", name="trip_work_entry_position"),
    )
    op.create_index("ix_trip_work_entries_trip_id", "trip_work_entries", ["trip_id"])

    op.add_column("trips", sa.Column("client_intro_color", sa.String(12)))
    op.add_column("trips", sa.Column("client_background", sa.String(12)))
    op.add_column("trip_days", sa.Column("client_title", sa.String(200)))
    for name, column_type in (
        ("client_title", sa.String(200)),
        ("client_description", sa.Text()),
        ("client_meeting_instructions", sa.Text()),
        ("client_icon", sa.String(12)),
        ("client_icon_color", sa.String(12)),
        ("client_text_color", sa.String(12)),
    ):
        op.add_column("trip_items", sa.Column(name, column_type))


def downgrade():
    for name in (
        "client_text_color", "client_icon_color", "client_icon", "client_meeting_instructions",
        "client_description", "client_title",
    ):
        op.drop_column("trip_items", name)
    op.drop_column("trip_days", "client_title")
    op.drop_column("trips", "client_background")
    op.drop_column("trips", "client_intro_color")
    op.drop_table("trip_work_entries")
