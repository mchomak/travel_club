"""Invalidate legacy links; links must be explicitly published and reissued.

Revision ID: d9284be67c10
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "d9284be67c10"
down_revision = "c4176d90ae21"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("UPDATE trips SET public_link_token = NULL WHERE public_link_token IS NOT NULL")
    op.create_table(
        "trip_publications",
        sa.Column("trip_id", sa.Uuid(), sa.ForeignKey("trips.id", ondelete="CASCADE"),
                  primary_key=True),
        sa.Column("source_version", sa.Integer(), nullable=False),
        sa.Column("media_revision", sa.Uuid(), nullable=False),
        sa.Column("published_by", sa.Uuid(), sa.ForeignKey("users.id", ondelete="RESTRICT"),
                  nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("document", postgresql.JSONB(), nullable=False),
        sa.Column("map_content", sa.LargeBinary(), nullable=True),
    )
    op.create_table(
        "trip_publication_photos",
        sa.Column("trip_id", sa.Uuid(),
                  sa.ForeignKey("trip_publications.trip_id", ondelete="CASCADE"), primary_key=True),
        sa.Column("photo_id", sa.String(80), primary_key=True),
        sa.Column("content", sa.LargeBinary(), nullable=False),
    )


def downgrade():
    op.execute("UPDATE trips SET public_link_token = NULL WHERE public_link_token IS NOT NULL")
    op.drop_table("trip_publication_photos")
    op.drop_table("trip_publications")
