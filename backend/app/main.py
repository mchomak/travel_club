import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.auth import router as auth_router
from app.config import get_settings
from app.import_drafts import router as import_drafts_router
from app.maps import router as maps_router
from app.photo_uploads import router as photo_uploads_router
from app.pricing import PricingError
from app.public_trips import router as public_trips_router
from app.research import router as research_router
from app.static_map_routes import router as static_maps_router
from app.trip_reimport_api import router as trip_reimport_router
from app.trips import router as trips_router
from app.validation import validation_message
from app.validation_ignores import router as validation_ignores_router


async def _retention_loop():
    from app.history_retention import run_retention

    while True:
        try:
            await asyncio.to_thread(run_retention, dry_run=False, scheduled=True)
        except Exception:
            logging.getLogger(__name__).exception("History retention failed")
        await asyncio.sleep(24 * 60 * 60)


@asynccontextmanager
async def _lifespan(application):
    task = None
    if get_settings().history_retention_enabled:
        task = asyncio.create_task(_retention_loop())
    try:
        yield
    finally:
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


def create_app() -> FastAPI:
    application = FastAPI(title="Travel Club", docs_url=None, redoc_url=None, lifespan=_lifespan)
    application.include_router(auth_router)
    application.include_router(trips_router)
    application.include_router(import_drafts_router)
    application.include_router(trip_reimport_router)
    application.include_router(validation_ignores_router)
    application.include_router(public_trips_router)
    application.include_router(research_router)
    application.include_router(maps_router)
    application.include_router(static_maps_router)
    application.include_router(photo_uploads_router)

    @application.exception_handler(PricingError)
    async def pricing_error(request: Request, exc: PricingError):
        return JSONResponse(
            {"code": "VALIDATION_ERROR", "message": str(exc)},
            status_code=422,
        )

    @application.middleware("http")
    async def csrf_guard(request: Request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            settings = get_settings()
            allowed_origins = settings.csrf_allowed_origins
            if request.headers.get("x-requested-with") != "TravelClub" or (
                origin is not None and origin not in allowed_origins
            ):
                return JSONResponse(
                    {"code": "CSRF_REJECTED", "message": "Обновите страницу и повторите действие"},
                    status_code=403,
                )
        response = await call_next(request)
        if "Cache-Control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @application.get("/api/health")
    def health():
        return {"status": "ok"}

    @application.exception_handler(HTTPException)
    async def http_error(request: Request, exc: HTTPException):
        detail = exc.detail
        body = (
            detail
            if isinstance(detail, dict)
            else {"code": f"HTTP_{exc.status_code}", "message": str(detail)}
        )
        return JSONResponse(body, status_code=exc.status_code, headers=exc.headers)

    @application.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        return JSONResponse(
            {
                "code": "VALIDATION_ERROR",
                "message": "Проверьте заполненные поля",
                "details": [
                    {"field": ".".join(map(str, e["loc"])), "message": validation_message(e)}
                    for e in exc.errors()
                ],
            },
            status_code=422,
        )

    return application


app = create_app()
