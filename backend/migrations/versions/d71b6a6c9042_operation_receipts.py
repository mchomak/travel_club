"""Separate durable operation receipts from detailed trip revisions."""

import sqlalchemy as sa
from alembic import op

revision = "d71b6a6c9042"
down_revision = "d9284be67c10"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_operation_receipts",
        sa.Column("trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"),
                  primary_key=True),
        sa.Column("operation_id", sa.Uuid(), primary_key=True),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("request_digest", sa.String(64), nullable=False),
        sa.CheckConstraint("trip_version > 0", name="trip_operation_receipt_version"),
    )
    op.create_table(
        "trip_history_retention_schedule",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("last_completed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("id = 1", name="trip_history_retention_singleton"),
    )
    op.execute("""
        INSERT INTO trip_operation_receipts
            (trip_id, created_by, operation_id, trip_version, request_digest)
        SELECT trip_id, created_by, operation_id, trip_version, request_digest
        FROM trip_revisions WHERE operation_id IS NOT NULL
    """)


def downgrade():
    op.drop_table("trip_history_retention_schedule")
    op.drop_table("trip_operation_receipts")
