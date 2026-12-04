"""Database seeding for SENTINEL-X Service Registry, topology, runbooks, and RAG memory."""

from __future__ import annotations

from datetime import timedelta

from flask import current_app

from .extensions import db
from .models import (
    Alert,
    AppUser,
    AuditEvent,
    DeploymentEvent,
    DeveloperAssignment,
    Incident,
    IncidentMemory,
    IncidentUserAssociation,
    LogEntry,
    MetricSample,
    NotificationPreference,
    RemediationContract,
    Runbook,
    Service,
    ServiceDependency,
    utcnow,
)
from .services.notification_service import associate_user_with_incident, notify_alert_event
from .services.rag_memory import compute_text_embedding
from .services.runbook_engine import seed_runbooks
from .services.telemetry import probe_all_services


def seed_initial_data() -> None:
    """Populate the 7-service registry, topology, runbooks, users, and historical memory."""
    seed_runbooks()

    if Service.query.count() > 0:
        _seed_users_and_assignments()
        return

    now = utcnow()
    is_testing = bool(current_app.config.get("TESTING", False))

    gw_url = current_app.config.get("API_GATEWAY_URL", "http://127.0.0.1:5101")
    pay_api_url = current_app.config.get("PAYMENT_API_URL", "http://127.0.0.1:5102")
    auth_url = current_app.config.get("AUTH_SERVICE_URL", "http://127.0.0.1:5103")
    sim_url = current_app.config.get("SIMULATOR_URL", "http://127.0.0.1:5001")
    order_url = current_app.config.get("ORDER_SERVICE_URL", "http://127.0.0.1:5104")
    redis_url = current_app.config.get("REDIS_CACHE_URL", "http://127.0.0.1:5105")

    services_spec = [
        {
            "slug": "api-gateway",
            "name": "Edge API Gateway",
            "container_name": "sentinel-api-gateway",
            "service_type": "http-microservice",
            "tier": "edge",
            "status": "healthy" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5101,
            "health_endpoint": f"{gw_url}/health",
            "metrics_endpoint": f"{gw_url}/metrics",
            "version": "v3.1.0",
            "owner_team": "Edge Platform",
            "cpu_pct": 28.4 if is_testing else None,
            "memory_pct": 44.0 if is_testing else None,
            "disk_pct": 31.0 if is_testing else None,
            "latency_ms": 32.0 if is_testing else None,
            "error_rate": 0.11 if is_testing else None,
            "request_rps": 640.0 if is_testing else None,
        },
        {
            "slug": "payment-api",
            "name": "Payment API",
            "container_name": "sentinel-payment-api",
            "service_type": "http-microservice",
            "tier": "api",
            "status": "degraded" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5102,
            "health_endpoint": f"{pay_api_url}/health",
            "metrics_endpoint": f"{pay_api_url}/metrics",
            "version": "v2.4.9",
            "owner_team": "Payments SRE",
            "cpu_pct": 46.2 if is_testing else None,
            "memory_pct": 58.1 if is_testing else None,
            "disk_pct": 38.0 if is_testing else None,
            "latency_ms": 620.0 if is_testing else None,
            "error_rate": 7.8 if is_testing else None,
            "request_rps": 410.0 if is_testing else None,
        },
        {
            "slug": "auth-service",
            "name": "Identity & Auth Service",
            "container_name": "sentinel-auth-service",
            "service_type": "http-microservice",
            "tier": "api",
            "status": "healthy" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5103,
            "health_endpoint": f"{auth_url}/health",
            "metrics_endpoint": f"{auth_url}/metrics",
            "version": "v1.18.4",
            "owner_team": "Security SRE",
            "cpu_pct": 24.5 if is_testing else None,
            "memory_pct": 39.2 if is_testing else None,
            "disk_pct": 27.0 if is_testing else None,
            "latency_ms": 28.0 if is_testing else None,
            "error_rate": 0.08 if is_testing else None,
            "request_rps": 520.0 if is_testing else None,
        },
        {
            "slug": "payment-service",
            "name": "Payment Core Service",
            "container_name": "sentinel-simulator",
            "service_type": "http-microservice",
            "tier": "core",
            "status": "degraded" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5001,
            "health_endpoint": f"{sim_url}/health",
            "metrics_endpoint": f"{sim_url}/metrics",
            "version": "v2.4.9",
            "owner_team": "Payments SRE",
            "cpu_pct": 54.0 if is_testing else None,
            "memory_pct": 64.5 if is_testing else None,
            "disk_pct": 41.0 if is_testing else None,
            "latency_ms": 940.0 if is_testing else None,
            "error_rate": 11.4 if is_testing else None,
            "request_rps": 390.0 if is_testing else None,
        },
        {
            "slug": "order-service",
            "name": "Order Processing Service",
            "container_name": "sentinel-order-service",
            "service_type": "http-microservice",
            "tier": "core",
            "status": "healthy" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5104,
            "health_endpoint": f"{order_url}/health",
            "metrics_endpoint": f"{order_url}/metrics",
            "version": "v4.2.0",
            "owner_team": "Commerce Core",
            "cpu_pct": 31.2 if is_testing else None,
            "memory_pct": 49.0 if is_testing else None,
            "disk_pct": 45.0 if is_testing else None,
            "latency_ms": 48.0 if is_testing else None,
            "error_rate": 0.18 if is_testing else None,
            "request_rps": 295.0 if is_testing else None,
        },
        {
            "slug": "postgres-primary",
            "name": "PostgreSQL Primary",
            "container_name": "sentinel-postgres",
            "service_type": "database",
            "tier": "data",
            "status": "critical" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5432,
            "health_endpoint": "sqlalchemy://DATABASE_URL",
            "metrics_endpoint": None,
            "version": "pg16.4",
            "owner_team": "Database Reliability",
            "cpu_pct": 86.5 if is_testing else None,
            "memory_pct": 81.2 if is_testing else None,
            "disk_pct": 62.0 if is_testing else None,
            "latency_ms": 1420.0 if is_testing else None,
            "error_rate": 21.6 if is_testing else None,
            "request_rps": 980.0 if is_testing else None,
            "active_failure_mode": "database_connection_failure" if is_testing else None,
        },
        {
            "slug": "redis-cache",
            "name": "Redis Session Cache",
            "container_name": "sentinel-redis-cache",
            "service_type": "cache-microservice",
            "tier": "data",
            "status": "healthy" if is_testing else "unknown",
            "monitoring_status": "active" if is_testing else "pending",
            "host": "127.0.0.1",
            "port": 5105,
            "health_endpoint": f"{redis_url}/health",
            "metrics_endpoint": f"{redis_url}/metrics",
            "version": "7.2.5",
            "owner_team": "Platform Cache",
            "cpu_pct": 19.0 if is_testing else None,
            "memory_pct": 51.4 if is_testing else None,
            "disk_pct": 22.0 if is_testing else None,
            "latency_ms": 6.5 if is_testing else None,
            "error_rate": 0.03 if is_testing else None,
            "request_rps": 1420.0 if is_testing else None,
        },
    ]

    svc_map: dict[str, Service] = {}
    for spec in services_spec:
        svc = Service(**spec)
        db.session.add(svc)
        svc_map[spec["slug"]] = svc
    db.session.flush()

    deps = [
        ("api-gateway", "payment-api", "http_sync", "critical"),
        ("api-gateway", "auth-service", "http_sync", "critical"),
        ("api-gateway", "order-service", "http_sync", "high"),
        ("payment-api", "payment-service", "http_sync", "critical"),
        ("payment-service", "postgres-primary", "db_pool", "critical"),
        ("order-service", "payment-service", "http_sync", "high"),
        ("order-service", "postgres-primary", "db_pool", "critical"),
        ("auth-service", "redis-cache", "cache_lookup", "high"),
    ]
    for src, dst, rel, crit in deps:
        db.session.add(
            ServiceDependency(
                source_service_id=svc_map[src].id,
                target_service_id=svc_map[dst].id,
                relationship_type=rel,
                criticality=crit,
            )
        )

    db.session.add_all(
        [
            DeploymentEvent(
                service_id=svc_map["payment-service"].id,
                version="v2.4.9",
                deployed_by="arjun.mehta",
                change_summary="Adjusted SQLAlchemy connection checkout timeout to 30s",
                config_diff="DB_POOL_MAX_OVERFLOW=25 -> 15",
                timestamp=now - timedelta(minutes=42),
            ),
            DeploymentEvent(
                service_id=svc_map["api-gateway"].id,
                version="v3.1.0",
                deployed_by="release-bot",
                change_summary="Updated TLS cipher suite and keep-alive timeout",
                config_diff="KEEPALIVE_TIMEOUT=65s",
                timestamp=now - timedelta(hours=5),
            ),
        ]
    )

    # Seed historical resolved incidents & RAG memories
    rb_cpu = Runbook.query.filter_by(runbook_id="RB-002").first()
    rb_disk = Runbook.query.filter_by(runbook_id="RB-004").first()
    rb_db = Runbook.query.filter_by(runbook_id="RB-005").first()

    hist1 = Incident(
        code="INC-2026-001",
        title="Auth Service CPU Saturation During Morning Login Burst",
        severity="P3",
        status="resolved",
        primary_service_id=svc_map["auth-service"].id,
        affected_services_json=["auth-service"],
        root_cause_summary="CPU Saturation & Thread Contention on Identity & Auth Service",
        confidence_score=0.88,
        confirmed_evidence_json=[
            {"type": "metric_anomaly", "service": "auth-service", "detail": "CPU=94.2%"}
        ],
        probable_cause_json={
            "title": "CPU Saturation & Thread Contention on Identity & Auth Service",
            "recommended_runbook_id": "RB-002",
            "verification_status": "verified_by_remediation",
        },
        mttr_seconds=38.0,
        created_at=now - timedelta(hours=18),
        resolved_at=now - timedelta(hours=18) + timedelta(seconds=38),
        timeline_json=[
            {
                "timestamp": (now - timedelta(hours=18)).isoformat() + "Z",
                "stage": "detection",
                "message": "CPU > 90% alert detected",
            },
            {
                "timestamp": (now - timedelta(hours=18) + timedelta(seconds=38)).isoformat() + "Z",
                "stage": "verification",
                "message": "Auto-executed RB-002; verified CPU < 45%",
            },
        ],
    )
    hist2 = Incident(
        code="INC-2026-002",
        title="Order Service Disk Volume 93% Full",
        severity="P3",
        status="resolved",
        primary_service_id=svc_map["order-service"].id,
        affected_services_json=["order-service"],
        root_cause_summary="Disk Volume Exhaustion on Order Processing Service",
        confidence_score=0.92,
        confirmed_evidence_json=[
            {"type": "metric_anomaly", "service": "order-service", "detail": "Disk=93.4%"}
        ],
        probable_cause_json={
            "title": "Disk Volume Exhaustion on Order Processing Service",
            "recommended_runbook_id": "RB-004",
            "verification_status": "verified_by_remediation",
        },
        mttr_seconds=26.0,
        created_at=now - timedelta(hours=7),
        resolved_at=now - timedelta(hours=7) + timedelta(seconds=26),
        timeline_json=[
            {
                "timestamp": (now - timedelta(hours=7)).isoformat() + "Z",
                "stage": "detection",
                "message": "Disk usage > 90% alert detected",
            },
            {
                "timestamp": (now - timedelta(hours=7) + timedelta(seconds=26)).isoformat() + "Z",
                "stage": "verification",
                "message": "Auto-executed RB-004; freed 14.2GB log archives",
            },
        ],
    )
    db.session.add_all([hist1, hist2])
    db.session.flush()

    if rb_cpu:
        rb_cpu.success_count += 3
        db.session.add(
            RemediationContract(
                contract_code="CTR-001",
                incident_id=hist1.id,
                runbook_id=rb_cpu.id,
                proposed_action="Execute RB-002 horizontal worker scale + throttle on auth-service",
                risk_score=24,
                risk_level="low",
                blast_radius="Identity & Auth Service + 1 downstream",
                requires_approval=False,
                approval_status="auto_approved",
                approved_by="policy-engine:low-risk",
                execution_status="succeeded",
                verification_result_json={"verified": True},
                created_at=hist1.created_at,
                completed_at=hist1.resolved_at,
            )
        )
    if rb_disk:
        rb_disk.success_count += 2
        db.session.add(
            RemediationContract(
                contract_code="CTR-002",
                incident_id=hist2.id,
                runbook_id=rb_disk.id,
                proposed_action="Execute RB-004 log rotation & temp purge on order-service",
                risk_score=20,
                risk_level="low",
                blast_radius="Order Processing Service",
                requires_approval=False,
                approval_status="auto_approved",
                approved_by="policy-engine:low-risk",
                execution_status="succeeded",
                verification_result_json={"verified": True},
                created_at=hist2.created_at,
                completed_at=hist2.resolved_at,
            )
        )

    memories = [
        {
            "incident_id": hist1.id,
            "incident_code": "INC-2026-001",
            "title": hist1.title,
            "service_slug": "auth-service",
            "symptom_signature": "high_cpu | thread_contention",
            "root_cause": hist1.root_cause_summary,
            "resolution_runbook_id": "RB-002",
            "outcome": "success",
            "effectiveness_score": 0.95,
            "lessons_learned": "Horizontal worker scale (+2) and rate throttling resolved auth CPU spike in 38s.",
        },
        {
            "incident_id": hist2.id,
            "incident_code": "INC-2026-002",
            "title": hist2.title,
            "service_slug": "order-service",
            "symptom_signature": "disk_exhaustion | enospc_risk",
            "root_cause": hist2.root_cause_summary,
            "resolution_runbook_id": "RB-004",
            "outcome": "success",
            "effectiveness_score": 0.97,
            "lessons_learned": "Rotating gzipped audit logs >24h immediately restored 34% free volume headroom.",
        },
        {
            "incident_id": None,
            "incident_code": "INC-2025-118",
            "title": "PostgreSQL Primary Connection Pool Saturation & Payment 503 Cascade",
            "service_slug": "postgres-primary",
            "symptom_signature": "database_connection_failure | api_latency",
            "root_cause": "Idle-in-transaction sessions filled max_connections on PostgreSQL Primary.",
            "resolution_runbook_id": "RB-005",
            "outcome": "success",
            "effectiveness_score": 0.93,
            "lessons_learned": "Terminating stale idle-in-transaction PIDs and resetting pooler restored downstream payment APIs.",
        },
    ]
    for mem in memories:
        text = f"{mem['title']} {mem['service_slug']} {mem['symptom_signature']} {mem['root_cause']} {mem['lessons_learned']}"
        mem["embedding_json"] = compute_text_embedding(text)
        db.session.add(IncidentMemory(**mem))

    # Only seed synthetic active incident in isolated unit-test mode;
    # live runtime probes real service health directly.
    if is_testing:
        for i in range(6):
            ts = now - timedelta(minutes=(6 - i) * 2)
            for svc in svc_map.values():
                db.session.add(
                    MetricSample(
                        service_id=svc.id,
                        timestamp=ts,
                        cpu_pct=svc.cpu_pct,
                        memory_pct=svc.memory_pct,
                        disk_pct=svc.disk_pct,
                        latency_ms=svc.latency_ms,
                        error_rate=svc.error_rate,
                        request_rps=svc.request_rps,
                        source="test-seed",
                    )
                )

        db.session.add_all(
            [
                LogEntry(
                    service_id=svc_map["postgres-primary"].id,
                    timestamp=now - timedelta(minutes=4),
                    level="FATAL",
                    source="db",
                    message="remaining connection slots exhausted (97/100 active); 41 sessions idle in transaction",
                    trace_id="tr-9021ab",
                ),
                LogEntry(
                    service_id=svc_map["payment-service"].id,
                    timestamp=now - timedelta(minutes=3),
                    level="ERROR",
                    source="app",
                    message="QueuePool limit of size 20 overflow 15 reached; connection timed out after 5000ms",
                    trace_id="tr-9021ab",
                ),
            ]
        )

        active_inc = Incident(
            code="INC-2026-003",
            title="Cascading Degradation Originating at PostgreSQL Primary: Connection Pool Exhaustion",
            severity="P1",
            status="awaiting_approval",
            primary_service_id=svc_map["postgres-primary"].id,
            affected_services_json=["postgres-primary", "payment-service", "payment-api"],
            root_cause_summary="Database Connection Pool Exhaustion on PostgreSQL Primary",
            confidence_score=0.92,
            investigation_engine_mode="deterministic-graph-rag",
            confirmed_evidence_json=[
                {
                    "type": "log_entry",
                    "service": "postgres-primary",
                    "detail": "[FATAL/db] remaining connection slots exhausted (97/100 active)",
                    "timestamp": (now - timedelta(minutes=4)).isoformat() + "Z",
                }
            ],
            probable_cause_json={
                "title": "Database Connection Pool Exhaustion on PostgreSQL Primary",
                "service_slug": "postgres-primary",
                "service_name": "PostgreSQL Primary",
                "mechanism": "Upstream PostgreSQL Primary reached 97/100 connections.",
                "confidence_score": 0.92,
                "verification_status": "probable_unverified",
                "recommended_runbook_id": "RB-005",
            },
            timeline_json=[
                {
                    "timestamp": (now - timedelta(minutes=4)).isoformat() + "Z",
                    "stage": "detection",
                    "message": "Ingested P1 alert from Prometheus",
                }
            ],
            created_at=now - timedelta(minutes=4),
        )
        db.session.add(active_inc)
        db.session.flush()
        db.session.add(
            Alert(
                fingerprint="seed-pg-conn-01",
                source="Prometheus",
                service_id=svc_map["postgres-primary"].id,
                severity="P1",
                title="PostgreSQL Primary Connection Slots Exhausted (97/100)",
                description="Active connection utilization exceeded 95% threshold.",
                alert_type="database_connection_failure",
                status="correlated",
                duplicate_count=3,
                incident_id=active_inc.id,
                first_seen_at=now - timedelta(minutes=4),
                last_seen_at=now - timedelta(minutes=1),
            )
        )
        if rb_db:
            db.session.add(
                RemediationContract(
                    contract_code="CTR-003",
                    incident_id=active_inc.id,
                    runbook_id=rb_db.id,
                    proposed_action="Execute RB-005 targeting PostgreSQL Primary",
                    risk_score=92,
                    risk_level="high",
                    blast_radius="PostgreSQL Primary + 4 downstream services",
                    requires_approval=True,
                    approval_status="pending",
                    execution_status="pending",
                    created_at=now - timedelta(minutes=1),
                )
            )
    else:
        db.session.add(
            AuditEvent(
                event_type="system_initialized",
                entity_type="system",
                entity_id="sentinel-x",
                actor="sentinel-agent",
                severity="info",
                summary="SENTINEL-X Service Registry initialized; live probing active",
                timestamp=now,
            )
        )

    db.session.commit()
    _seed_users_and_assignments()

    if current_app.config.get("ENABLE_LIVE_PROBES", True):
        probe_all_services(force=True, auto_alert=False)


def _seed_users_and_assignments() -> None:
    """Seed real role-based users, developer service ownership, and notification preferences."""
    users_spec = [
        {
            "username": "alice-customer",
            "display_name": "Alice Johnson",
            "email": "alice@customer.example",
            "role": "user",
            "team": "Customer",
        },
        {
            "username": "bob-customer",
            "display_name": "Bob Smith",
            "email": "bob@customer.example",
            "role": "user",
            "team": "Customer",
        },
        {
            "username": "dev-payments",
            "display_name": "Priya Nair (Payments Dev)",
            "email": "priya@company.example",
            "role": "developer",
            "team": "Payments Engineering",
        },
        {
            "username": "dev-platform",
            "display_name": "Marcus Chen (Platform Dev)",
            "email": "marcus@company.example",
            "role": "developer",
            "team": "Core Platform Engineering",
        },
        {
            "username": "local-sre",
            "display_name": "On-Call SRE",
            "email": "sre-oncall@company.example",
            "role": "sre",
            "team": "Site Reliability",
        },
        {
            "username": "admin-lead",
            "display_name": "Elena Rostova (Platform Admin)",
            "email": "admin@company.example",
            "role": "admin",
            "team": "Infrastructure Command",
        },
    ]

    user_map: dict[str, AppUser] = {}
    for spec in users_spec:
        existing = AppUser.query.filter_by(username=spec["username"]).first()
        if not existing:
            existing = AppUser(**spec)
            db.session.add(existing)
            db.session.flush()
        user_map[spec["username"]] = existing

        if not NotificationPreference.query.filter_by(username=spec["username"]).first():
            db.session.add(
                NotificationPreference(
                    username=spec["username"],
                    email_address=spec["email"],
                )
            )

    assignment_map = {
        "dev-payments": ["payment-api", "payment-service", "order-service"],
        "dev-platform": ["api-gateway", "auth-service", "redis-cache", "postgres-primary"],
        "local-sre": [
            "api-gateway",
            "payment-api",
            "auth-service",
            "payment-service",
            "order-service",
            "redis-cache",
            "postgres-primary",
        ],
    }
    svc_by_slug = {s.slug: s for s in Service.query.all()}
    for username, slugs in assignment_map.items():
        user_obj = user_map.get(username)
        if not user_obj:
            continue
        for idx, slug in enumerate(slugs):
            svc = svc_by_slug.get(slug)
            if not svc:
                continue
            exists = DeveloperAssignment.query.filter_by(
                username=username, service_id=svc.id
            ).first()
            if not exists:
                db.session.add(
                    DeveloperAssignment(
                        user_id=user_obj.id,
                        username=username,
                        service_id=svc.id,
                        is_primary=(idx == 0),
                        on_call=True,
                    )
                )
    db.session.flush()

    # Associate alice-customer with the active seeded test incident INC-2026-003 (if present)
    active_seed_inc = Incident.query.filter_by(code="INC-2026-003").first()
    if active_seed_inc and active_seed_inc.primary_service:
        associate_user_with_incident(
            active_seed_inc.id,
            "alice-customer",
            relationship_type="reporter",
            reported_summary="Checkout payments timing out when confirming card order",
        )
        notify_alert_event(
            incident=active_seed_inc,
            service=active_seed_inc.primary_service,
            alert_type="database_connection_failure",
            severity=active_seed_inc.severity,
            description=active_seed_inc.description or active_seed_inc.title,
            is_new_incident=True,
        )
    db.session.commit()
