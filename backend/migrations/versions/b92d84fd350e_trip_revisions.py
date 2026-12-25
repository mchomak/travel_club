"""Keep version history and optional PUT receipts separate from reimport snapshots."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "b92d84fd350e"
down_revision = "a84d72fc419e"
branch_labels = None
depends_on = None


def upgrade():
    # Existing heads are captured under the trip lock before the next edit. This avoids
    # guessing historical authors or serializing ORM-managed documents in the migration.
    op.create_table(
        "trip_revisions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("data", JSONB(), nullable=False),
        sa.Column("operation_id", sa.Uuid()),
        sa.Column("request_digest", sa.String(64)),
        sa.CheckConstraint("trip_version > 0", name="trip_revision_version"),
        sa.UniqueConstraint("trip_id", "trip_version", name="uq_trip_revision_version"),
        sa.CheckConstraint(
            "(operation_id IS NULL AND request_digest IS NULL) OR "
            "(operation_id IS NOT NULL AND request_digest IS NOT NULL AND created_by IS NOT NULL)",
            name="trip_revision_receipt",
        ),
    )
    op.create_index("uq_trip_revision_operation", "trip_revisions",
                    ["trip_id", "created_by", "operation_id"], unique=True,
                    postgresql_where=sa.text("operation_id IS NOT NULL"))


def downgrade():
    op.drop_table("trip_revisions")
