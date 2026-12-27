"""Persist shared validation finding lifecycle independently of child rows."""

import sqlalchemy as sa
from alembic import op

revision = "c4176d90ae21"
down_revision = "b92d84fd350e"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "trip_validation_findings",
        sa.Column("trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("issue_id", sa.String(80), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("issue", sa.JSON(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("deferred", sa.Boolean(), nullable=False),
    )


def downgrade():
    op.drop_table("trip_validation_findings")

