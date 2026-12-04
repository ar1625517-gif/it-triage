"""IT Triage Flask application factory."""

from __future__ import annotations

import logging
import os
import time

from flask import Flask, Response, g, jsonify, request
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from .config import Config
from .extensions import cors, db, migrate, socketio
from .routes.auth import auth_bp
from .routes.copilot import copilot_bp
from .routes.dashboard import dashboard_bp
from .routes.incidents import incidents_bp
from .routes.integrations import integrations_bp
from .routes.memory import memory_bp
from .routes.notifications import notifications_bp
from .routes.runbooks import runbooks_bp
from .routes.services import services_bp
from .routes.simulation import simulation_bp
from .seed import seed_initial_data
from .services.system_metrics import record_http_request
from .services.telemetry import start_background_ticker


def create_app(config_object: type[Config] | None = None, seed: bool = True) -> Flask:
    """Create and configure the IT Triage Flask + SocketIO application."""
    app = Flask(__name__)
    app.config.from_object(config_object or Config)

    logging.basicConfig(
        level=logging.INFO,
        format='{"time":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}',
    )

    origins = app.config.get("CORS_ORIGINS", "*")
    cors_origins = [o.strip() for o in origins.split(",")] if origins != "*" else "*"

    db.init_app(app)
    migrate.init_app(app, db)
    cors.init_app(app, resources={r"/api/*": {"origins": cors_origins}})
    socketio.init_app(app, cors_allowed_origins=cors_origins)

    @app.before_request
    def _track_req_start():
        g._req_start = time.perf_counter()

    @app.after_request
    def _track_req_end(response):
        start = getattr(g, "_req_start", None)
        if start is not None and request.path != "/metrics":
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            record_http_request(elapsed_ms, response.status_code)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.errorhandler(404)
    def handle_404(_err):
        return jsonify({"error": "Resource not found"}), 404

    @app.errorhandler(500)
    def handle_500(err):
        app.logger.error("Unhandled internal server error: %s", err)
        return jsonify({"error": "Internal server error"}), 500

    app.register_blueprint(auth_bp)
    app.register_blueprint(copilot_bp)
    app.register_blueprint(dashboard_bp)
    app.register_blueprint(incidents_bp)
    app.register_blueprint(integrations_bp)
    app.register_blueprint(services_bp)
    app.register_blueprint(runbooks_bp)
    app.register_blueprint(memory_bp)
    app.register_blueprint(notifications_bp)
    app.register_blueprint(simulation_bp)

    @app.get("/api/health")
    def health():
        return jsonify(
            {
                "status": "ok",
                "service": "it-triage-backend",
                "llm_configured": bool(app.config.get("LLM_API_KEY")),
                "require_auth": bool(app.config.get("REQUIRE_AUTH")),
            }
        )

    @app.get("/metrics")
    def prometheus_metrics():
        return Response(generate_latest(), mimetype=CONTENT_TYPE_LATEST)

    with app.app_context():
        db.create_all()
        if seed:
            seed_initial_data()

    if not app.config.get("TESTING") and os.environ.get("WERKZEUG_RUN_MAIN", "true") == "true":
        start_background_ticker(app)

    return app
