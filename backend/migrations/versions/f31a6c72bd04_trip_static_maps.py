"""One selection, generation lease and lossless image per map scope."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

revision = "f31a6c72bd04"
down_revision = "e72d48a2c501"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_static_maps",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("day_id", sa.Uuid()),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("stops", pg.JSONB(), nullable=False),
        sa.Column("proof_key", sa.LargeBinary(), nullable=False),
        sa.Column("lease", sa.Uuid()),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column("failed_hash", sa.String(64)),
        sa.Column("error", sa.Text()),
        sa.Column("input_hash", sa.String(64)),
        sa.Column("content", sa.LargeBinary()),
        sa.Column("mime_type", sa.String(30)),
        sa.Column("width", sa.Integer()),
        sa.Column("height", sa.Integer()),
        sa.Column("size_bytes", sa.Integer()),
        sa.Column("generated_at", sa.DateTime(timezone=True)),
        sa.Column("render_version", sa.Integer()),
        sa.ForeignKeyConstraint(["trip_id", "day_id"], ["trip_days.trip_id", "trip_days.id"],
                                ondelete="CASCADE", name="fk_map_day_same_trip"),
        sa.CheckConstraint("(kind = 'overview' AND day_id IS NULL) OR "
                           "(kind = 'day' AND day_id IS NOT NULL)", name="map_kind_scope"),
    )
    op.create_index("uq_static_map_overview", "trip_static_maps", ["trip_id"], unique=True,
                    postgresql_where=sa.text("kind = 'overview'"))
    op.create_index("uq_static_map_day", "trip_static_maps", ["trip_id", "day_id"], unique=True,
                    postgresql_where=sa.text("kind = 'day'"))


def downgrade():
    op.drop_table("trip_static_maps")
