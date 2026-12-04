"""SQLAlchemy domain models for IT Triage."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .extensions import db


def utcnow() -> datetime:
    """Return timezone-naive UTC datetime for consistent SQLite/Postgres storage."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Service(db.Model):
    __tablename__ = "services"

    id = db.Column(db.Integer, primary_key=True)
    slug = db.Column(db.String(64), unique=True, nullable=False, index=True)
    name = db.Column(db.String(120), nullable=False)
    container_name = db.Column(db.String(120), nullable=False, default="")
    service_type = db.Column(db.String(64), nullable=False, default="http-microservice")
    tier = db.Column(db.String(32), nullable=False, default="core")
    status = db.Column(db.String(32), nullable=False, default="unknown")
    monitoring_status = db.Column(db.String(32), nullable=False, default="pending")

    host = db.Column(db.String(120), nullable=False, default="127.0.0.1")
    port = db.Column(db.Integer, nullable=False, default=8080)
    health_endpoint = db.Column(db.String(256), nullable=True)
    metrics_endpoint = db.Column(db.String(256), nullable=True)
    version = db.Column(db.String(32), nullable=False, default="v2.4.1")
    owner_team = db.Column(db.String(64), nullable=False, default="Platform SRE")

    # Nullable real telemetry fields (None -> rendered as N/A when unavailable/stopped)
    cpu_pct = db.Column(db.Float, nullable=True)
    memory_pct = db.Column(db.Float, nullable=True)
    memory_mb = db.Column(db.Float, nullable=True)
    disk_pct = db.Column(db.Float, nullable=True)
    latency_ms = db.Column(db.Float, nullable=True)
    response_time_ms = db.Column(db.Float, nullable=True)
    error_rate = db.Column(db.Float, nullable=True)
    request_rps = db.Column(db.Float, nullable=True)
    metric_source = db.Column(db.String(64), nullable=True, default="health-probe")

    active_failure_mode = db.Column(db.String(64), nullable=True)
    last_health_check = db.Column(db.DateTime, nullable=True)
    last_heartbeat = db.Column(db.DateTime, nullable=False, default=utcnow)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    outgoing_dependencies = db.relationship(
        "ServiceDependency",
        foreign_keys="ServiceDependency.source_service_id",
        lazy="select",
    )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "slug": self.slug,
            "name": self.name,
            "container_name": self.container_name or self.slug,
            "service_type": self.service_type,
            "tier": self.tier,
            "status": self.status,
            "monitoring_status": self.monitoring_status,
            "host": self.host,
            "port": self.port,
            "health_endpoint": self.health_endpoint,
            "metrics_endpoint": self.metrics_endpoint,
            "version": self.version,
            "owner_team": self.owner_team,
            "cpu_pct": round(self.cpu_pct, 2) if self.cpu_pct is not None else None,
            "memory_pct": round(self.memory_pct, 2) if self.memory_pct is not None else None,
            "memory_mb": round(self.memory_mb, 1) if self.memory_mb is not None else None,
            "disk_pct": round(self.disk_pct, 2) if self.disk_pct is not None else None,
            "latency_ms": round(self.latency_ms, 2) if self.latency_ms is not None else None,
            "response_time_ms": (
                round(self.response_time_ms, 2) if self.response_time_ms is not None else None
            ),
            "error_rate": round(self.error_rate, 3) if self.error_rate is not None else None,
            "request_rps": round(self.request_rps, 1) if self.request_rps is not None else None,
            "metric_source": self.metric_source,
            "active_failure_mode": self.active_failure_mode,
            "is_simulated_fault": bool(self.active_failure_mode),
            "dependencies": [
                d.target_service.slug for d in self.outgoing_dependencies if d.target_service
            ],
            "last_health_check": (
                self.last_health_check.isoformat() + "Z"
                if self.last_health_check
                else None
            ),
            "last_heartbeat": self.last_heartbeat.isoformat() + "Z",
        }


class ServiceDependency(db.Model):
    __tablename__ = "service_dependencies"

    id = db.Column(db.Integer, primary_key=True)
    source_service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False
    )
    target_service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False
    )
    relationship_type = db.Column(db.String(32), nullable=False, default="http_sync")
    criticality = db.Column(db.String(16), nullable=False, default="high")

    source_service = db.relationship(
        "Service", foreign_keys=[source_service_id], overlaps="outgoing_dependencies"
    )
    target_service = db.relationship("Service", foreign_keys=[target_service_id])

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "source_service_id": self.source_service_id,
            "target_service_id": self.target_service_id,
            "source_slug": self.source_service.slug if self.source_service else None,
            "target_slug": self.target_service.slug if self.target_service else None,
            "relationship_type": self.relationship_type,
            "criticality": self.criticality,
        }


class MetricSample(db.Model):
    __tablename__ = "metric_samples"

    id = db.Column(db.Integer, primary_key=True)
    service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    timestamp = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)
    cpu_pct = db.Column(db.Float, nullable=True)
    memory_pct = db.Column(db.Float, nullable=True)
    disk_pct = db.Column(db.Float, nullable=True)
    latency_ms = db.Column(db.Float, nullable=True)
    error_rate = db.Column(db.Float, nullable=True)
    request_rps = db.Column(db.Float, nullable=True)
    source = db.Column(db.String(64), nullable=True, default="probe")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "service_id": self.service_id,
            "timestamp": self.timestamp.isoformat() + "Z",
            "cpu_pct": round(self.cpu_pct, 2) if self.cpu_pct is not None else None,
            "memory_pct": round(self.memory_pct, 2) if self.memory_pct is not None else None,
            "disk_pct": round(self.disk_pct, 2) if self.disk_pct is not None else None,
            "latency_ms": round(self.latency_ms, 2) if self.latency_ms is not None else None,
            "error_rate": round(self.error_rate, 3) if self.error_rate is not None else None,
            "request_rps": round(self.request_rps, 1) if self.request_rps is not None else None,
            "source": self.source,
        }


class LogEntry(db.Model):
    __tablename__ = "log_entries"

    id = db.Column(db.Integer, primary_key=True)
    service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    timestamp = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)
    level = db.Column(db.String(16), nullable=False, default="INFO")
    source = db.Column(db.String(32), nullable=False, default="app")
    message = db.Column(db.Text, nullable=False)
    trace_id = db.Column(db.String(64), nullable=True)
    metadata_json = db.Column(db.JSON, nullable=False, default=dict)

    service = db.relationship("Service")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "service_id": self.service_id,
            "service_slug": self.service.slug if self.service else None,
            "service_name": self.service.name if self.service else None,
            "timestamp": self.timestamp.isoformat() + "Z",
            "level": self.level,
            "source": self.source,
            "message": self.message,
            "trace_id": self.trace_id,
            "metadata": self.metadata_json or {},
        }


class DeploymentEvent(db.Model):
    __tablename__ = "deployment_events"

    id = db.Column(db.Integer, primary_key=True)
    service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    version = db.Column(db.String(32), nullable=False)
    deployed_by = db.Column(db.String(64), nullable=False)
    change_summary = db.Column(db.Text, nullable=False)
    config_diff = db.Column(db.Text, nullable=True)
    status = db.Column(db.String(32), nullable=False, default="succeeded")
    timestamp = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)

    service = db.relationship("Service")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "service_id": self.service_id,
            "service_slug": self.service.slug if self.service else None,
            "service_name": self.service.name if self.service else None,
            "version": self.version,
            "deployed_by": self.deployed_by,
            "change_summary": self.change_summary,
            "config_diff": self.config_diff,
            "status": self.status,
            "timestamp": self.timestamp.isoformat() + "Z",
        }


class Alert(db.Model):
    __tablename__ = "alerts"

    id = db.Column(db.Integer, primary_key=True)
    fingerprint = db.Column(db.String(128), nullable=False, index=True)
    source = db.Column(db.String(64), nullable=False, default="Prometheus")
    service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    severity = db.Column(db.String(8), nullable=False, default="P2")
    title = db.Column(db.String(200), nullable=False)
    description = db.Column(db.Text, nullable=False)
    alert_type = db.Column(db.String(64), nullable=False, default="service_unavailable")
    status = db.Column(db.String(32), nullable=False, default="firing", index=True)
    duplicate_count = db.Column(db.Integer, nullable=False, default=1)
    is_simulated = db.Column(db.Boolean, nullable=False, default=False)
    acknowledged_by = db.Column(db.String(64), nullable=True)
    acknowledged_at = db.Column(db.DateTime, nullable=True)
    incident_id = db.Column(
        db.Integer, db.ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    raw_payload_json = db.Column(db.JSON, nullable=False, default=dict)
    first_seen_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    last_seen_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    resolved_at = db.Column(db.DateTime, nullable=True)

    service = db.relationship("Service")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "fingerprint": self.fingerprint,
            "source": self.source,
            "service_id": self.service_id,
            "service_slug": self.service.slug if self.service else None,
            "service_name": self.service.name if self.service else None,
            "severity": self.severity,
            "title": self.title,
            "description": self.description,
            "alert_type": self.alert_type,
            "status": self.status,
            "duplicate_count": self.duplicate_count,
            "is_simulated": self.is_simulated,
            "acknowledged_by": self.acknowledged_by,
            "acknowledged_at": (
                self.acknowledged_at.isoformat() + "Z" if self.acknowledged_at else None
            ),
            "incident_id": self.incident_id,
            "raw_payload": self.raw_payload_json or {},
            "first_seen_at": self.first_seen_at.isoformat() + "Z",
            "last_seen_at": self.last_seen_at.isoformat() + "Z",
            "resolved_at": (self.resolved_at.isoformat() + "Z") if self.resolved_at else None,
        }


class Incident(db.Model):
    __tablename__ = "incidents"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(32), unique=True, nullable=False, index=True)
    title = db.Column(db.String(240), nullable=False)
    description = db.Column(db.Text, nullable=True)
    severity = db.Column(db.String(8), nullable=False, default="P2", index=True)
    status = db.Column(db.String(32), nullable=False, default="open", index=True)
    is_simulated = db.Column(db.Boolean, nullable=False, default=False)

    primary_service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="SET NULL"), nullable=True
    )
    affected_services_json = db.Column(db.JSON, nullable=False, default=list)
    correlation_explanation = db.Column(db.Text, nullable=True)

    root_cause_summary = db.Column(db.Text, nullable=True)
    confidence_score = db.Column(db.Float, nullable=True)
    confirmed_evidence_json = db.Column(db.JSON, nullable=False, default=list)
    probable_cause_json = db.Column(db.JSON, nullable=False, default=dict)
    root_cause_candidates_json = db.Column(db.JSON, nullable=False, default=list)
    contributing_factors_json = db.Column(db.JSON, nullable=False, default=list)
    alternative_hypotheses_json = db.Column(db.JSON, nullable=False, default=list)
    unknown_evidence_json = db.Column(db.JSON, nullable=False, default=list)
    recommended_steps_json = db.Column(db.JSON, nullable=False, default=list)
    investigation_explanation = db.Column(db.Text, nullable=True)
    investigation_engine_mode = db.Column(db.String(32), nullable=True)
    timeline_json = db.Column(db.JSON, nullable=False, default=list)

    mttr_seconds = db.Column(db.Float, nullable=True)
    detected_at = db.Column(db.DateTime, nullable=True)
    escalated_to = db.Column(db.String(120), nullable=True)
    escalation_reason = db.Column(db.Text, nullable=True)

    created_at = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)
    resolved_at = db.Column(db.DateTime, nullable=True)

    primary_service = db.relationship("Service", foreign_keys=[primary_service_id])
    alerts = db.relationship("Alert", backref="incident", lazy="select")
    contracts = db.relationship("RemediationContract", backref="incident", lazy="select")

    def _compute_lifecycle(self) -> dict[str, str]:
        latest_contract = self.contracts[-1] if self.contracts else None
        prob_status = (self.probable_cause_json or {}).get("verification_status")
        if prob_status == "verified_by_remediation":
            rca_status = "verified"
        elif prob_status == "inconclusive":
            rca_status = "inconclusive"
        elif self.root_cause_summary:
            rca_status = "identified"
        else:
            rca_status = "pending"

        rem_status = "none"
        ver_status = "pending"
        if latest_contract:
            if latest_contract.approval_status == "rejected":
                rem_status = "rejected"
            elif latest_contract.execution_status == "succeeded":
                rem_status = "succeeded"
            elif latest_contract.execution_status == "rolled_back":
                rem_status = "rolled_back"
            elif latest_contract.execution_status == "failed":
                rem_status = "failed"
            elif latest_contract.execution_status == "running":
                rem_status = "executing"
            elif latest_contract.approval_status == "pending":
                rem_status = "awaiting_approval"
            else:
                rem_status = "proposed"

            if latest_contract.verification_result_json:
                ver_status = (
                    "verified"
                    if latest_contract.verification_result_json.get("verified")
                    else "failed"
                )

        stage_map = {
            "open": "DETECTED",
            "investigating": "INVESTIGATING",
            "awaiting_approval": "AWAITING APPROVAL",
            "remediating": "EXECUTING",
            "verifying": "VERIFYING",
            "resolved": "RESOLVED",
            "escalated": "ESCALATED",
        }
        stage = stage_map.get(self.status, self.status.upper())
        if self.status in {"open", "investigating"} and self.root_cause_summary:
            stage = "ROOT CAUSE IDENTIFIED"
        if latest_contract:
            if latest_contract.approval_status == "rejected":
                stage = "REJECTED"
            elif latest_contract.execution_status == "rolled_back":
                stage = "VERIFICATION FAILED"
            elif latest_contract.execution_status == "failed":
                stage = "EXECUTION FAILED"
            elif (
                latest_contract.approval_status in {"approved", "auto_approved"}
                and latest_contract.execution_status == "pending"
            ):
                stage = "REMEDIATION PROPOSED"

        return {
            "lifecycle_stage": stage,
            "root_cause_status": rca_status,
            "remediation_status": rem_status,
            "verification_status": ver_status,
        }

    def to_dict(self, include_details: bool = False) -> dict[str, Any]:
        lifecycle = self._compute_lifecycle()
        data: dict[str, Any] = {
            "id": self.id,
            "code": self.code,
            "title": self.title,
            "description": self.description
            or (self.alerts[0].description if self.alerts else self.title),
            "severity": self.severity,
            "status": self.status,
            "is_simulated": self.is_simulated,
            **lifecycle,
            "primary_service_id": self.primary_service_id,
            "primary_service_slug": self.primary_service.slug if self.primary_service else None,
            "primary_service_name": self.primary_service.name if self.primary_service else None,
            "affected_services": self.affected_services_json or [],
            "correlation_explanation": self.correlation_explanation,
            "alert_references": [
                {
                    "id": a.id,
                    "fingerprint": a.fingerprint,
                    "title": a.title,
                    "severity": a.severity,
                    "status": a.status,
                }
                for a in self.alerts
            ],
            "root_cause_summary": self.root_cause_summary,
            "confidence_score": self.confidence_score,
            "investigation_engine_mode": self.investigation_engine_mode,
            "mttr_seconds": self.mttr_seconds,
            "escalated_to": self.escalated_to,
            "escalation_reason": self.escalation_reason,
            "alert_count": len(self.alerts),
            "detection_time": (self.detected_at or self.created_at).isoformat() + "Z",
            "created_at": self.created_at.isoformat() + "Z",
            "updated_at": self.updated_at.isoformat() + "Z",
            "resolution_time": (self.resolved_at.isoformat() + "Z") if self.resolved_at else None,
            "resolved_at": (self.resolved_at.isoformat() + "Z") if self.resolved_at else None,
        }
        if include_details:
            data.update(
                {
                    "confirmed_evidence": self.confirmed_evidence_json or [],
                    "probable_cause": self.probable_cause_json or {},
                    "root_cause_candidates": self.root_cause_candidates_json or [],
                    "contributing_factors": self.contributing_factors_json or [],
                    "alternative_hypotheses": self.alternative_hypotheses_json or [],
                    "unknown_evidence": self.unknown_evidence_json or [],
                    "recommended_steps": self.recommended_steps_json or [],
                    "investigation_explanation": self.investigation_explanation,
                    "timeline": self.timeline_json or [],
                    "alerts": [a.to_dict() for a in self.alerts],
                    "contracts": [c.to_dict() for c in self.contracts],
                }
            )
        return data


class Runbook(db.Model):
    __tablename__ = "runbooks"

    id = db.Column(db.Integer, primary_key=True)
    runbook_id = db.Column(db.String(32), unique=True, nullable=False, index=True)
    name = db.Column(db.String(160), nullable=False)
    description = db.Column(db.Text, nullable=False)
    incident_types_json = db.Column(db.JSON, nullable=False, default=list)
    preconditions_json = db.Column(db.JSON, nullable=False, default=list)
    diagnostic_steps_json = db.Column(db.JSON, nullable=False, default=list)
    remediation_steps_json = db.Column(db.JSON, nullable=False, default=list)
    verification_checks_json = db.Column(db.JSON, nullable=False, default=list)
    rollback_steps_json = db.Column(db.JSON, nullable=False, default=list)
    trigger_conditions_json = db.Column(db.JSON, nullable=False, default=list)
    required_permissions_json = db.Column(db.JSON, nullable=False, default=list)
    timeout_sec = db.Column(db.Integer, nullable=False, default=120)
    failure_handling = db.Column(
        db.Text,
        nullable=False,
        default="Halt remaining remediation steps on check failure, execute rollback steps, and escalate to On-Call SRE.",
    )
    risk_level = db.Column(db.String(16), nullable=False, default="medium")
    estimated_duration_sec = db.Column(db.Integer, nullable=False, default=45)
    requires_approval_default = db.Column(db.Boolean, nullable=False, default=True)
    success_count = db.Column(db.Integer, nullable=False, default=0)
    failure_count = db.Column(db.Integer, nullable=False, default=0)
    last_executed_at = db.Column(db.DateTime, nullable=True)

    @property
    def success_rate(self) -> float:
        total = self.success_count + self.failure_count
        if total == 0:
            return 100.0
        return round((self.success_count / total) * 100.0, 1)

    def to_dict(self) -> dict[str, Any]:
        triggers = self.trigger_conditions_json or [
            f"Incident classified as {t}" for t in (self.incident_types_json or [])
        ]
        perms = self.required_permissions_json or (
            ["sre:execute", "admin:approve"]
            if self.risk_level in {"high", "critical"}
            else ["sre:execute"]
        )
        verif = self.verification_checks_json or []
        rollbacks = self.rollback_steps_json or []
        return {
            "id": self.id,
            "runbook_id": self.runbook_id,
            "name": self.name,
            "description": self.description,
            "incident_types": self.incident_types_json or [],
            "trigger_conditions": triggers,
            "preconditions": self.preconditions_json or [],
            "diagnostic_steps": self.diagnostic_steps_json or [],
            "remediation_steps": self.remediation_steps_json or [],
            "execution_steps": list(self.diagnostic_steps_json or [])
            + list(self.remediation_steps_json or []),
            "verification_checks": verif,
            "success_criteria": verif,
            "rollback_steps": rollbacks,
            "rollback_strategy": " -> ".join(rollbacks) if rollbacks else "Escalate to On-Call SRE",
            "required_permissions": perms,
            "timeout_sec": self.timeout_sec or 120,
            "failure_handling": self.failure_handling,
            "risk_level": self.risk_level,
            "estimated_duration_sec": self.estimated_duration_sec,
            "requires_approval_default": self.requires_approval_default,
            "success_count": self.success_count,
            "failure_count": self.failure_count,
            "success_rate": self.success_rate,
            "last_executed_at": (
                self.last_executed_at.isoformat() + "Z" if self.last_executed_at else None
            ),
        }


class RemediationContract(db.Model):
    __tablename__ = "remediation_contracts"

    id = db.Column(db.Integer, primary_key=True)
    contract_code = db.Column(db.String(32), unique=True, nullable=False, index=True)
    incident_id = db.Column(
        db.Integer, db.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    runbook_id = db.Column(
        db.Integer, db.ForeignKey("runbooks.id", ondelete="CASCADE"), nullable=False
    )
    proposed_action = db.Column(db.Text, nullable=False)
    risk_score = db.Column(db.Integer, nullable=False, default=50)
    risk_level = db.Column(db.String(16), nullable=False, default="medium")
    blast_radius = db.Column(db.String(160), nullable=False, default="Single service")
    preconditions_checked_json = db.Column(db.JSON, nullable=False, default=list)

    requires_approval = db.Column(db.Boolean, nullable=False, default=True)
    approval_status = db.Column(db.String(32), nullable=False, default="pending")
    approved_by = db.Column(db.String(64), nullable=True)
    approval_note = db.Column(db.Text, nullable=True)

    execution_status = db.Column(db.String(32), nullable=False, default="pending")
    execution_logs_json = db.Column(db.JSON, nullable=False, default=list)
    verification_result_json = db.Column(db.JSON, nullable=True)

    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)
    executed_at = db.Column(db.DateTime, nullable=True)
    completed_at = db.Column(db.DateTime, nullable=True)

    runbook = db.relationship("Runbook")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "contract_code": self.contract_code,
            "incident_id": self.incident_id,
            "incident_code": self.incident.code if self.incident else None,
            "incident_title": self.incident.title if self.incident else None,
            "runbook_id": self.runbook_id,
            "runbook_code": self.runbook.runbook_id if self.runbook else None,
            "runbook_name": self.runbook.name if self.runbook else None,
            "proposed_action": self.proposed_action,
            "risk_score": self.risk_score,
            "risk_level": self.risk_level,
            "blast_radius": self.blast_radius,
            "preconditions_checked": self.preconditions_checked_json or [],
            "requires_approval": self.requires_approval,
            "approval_status": self.approval_status,
            "approved_by": self.approved_by,
            "approval_note": self.approval_note,
            "execution_status": self.execution_status,
            "execution_logs": self.execution_logs_json or [],
            "verification_result": self.verification_result_json,
            "created_at": self.created_at.isoformat() + "Z",
            "executed_at": (self.executed_at.isoformat() + "Z") if self.executed_at else None,
            "completed_at": (self.completed_at.isoformat() + "Z") if self.completed_at else None,
        }


class IncidentMemory(db.Model):
    __tablename__ = "incident_memories"

    id = db.Column(db.Integer, primary_key=True)
    incident_id = db.Column(
        db.Integer, db.ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True
    )
    incident_code = db.Column(db.String(32), nullable=False)
    title = db.Column(db.String(240), nullable=False)
    service_slug = db.Column(db.String(64), nullable=False, index=True)
    affected_services_json = db.Column(db.JSON, nullable=False, default=list)
    symptom_signature = db.Column(db.Text, nullable=False)
    root_cause = db.Column(db.Text, nullable=False)
    supporting_evidence_json = db.Column(db.JSON, nullable=False, default=list)
    resolution_runbook_id = db.Column(db.String(32), nullable=False)
    remediation_actions_json = db.Column(db.JSON, nullable=False, default=list)
    approval_details_json = db.Column(db.JSON, nullable=False, default=dict)
    outcome = db.Column(db.String(16), nullable=False, default="success")
    effectiveness_score = db.Column(db.Float, nullable=False, default=0.9)
    recovery_duration_sec = db.Column(db.Float, nullable=True)
    lessons_learned = db.Column(db.Text, nullable=False)
    is_simulated = db.Column(db.Boolean, nullable=False, default=False)
    embedding_json = db.Column(db.JSON, nullable=False, default=list)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "incident_id": self.incident_id,
            "incident_code": self.incident_code,
            "title": self.title,
            "service_slug": self.service_slug,
            "affected_services": self.affected_services_json or [self.service_slug],
            "symptom_signature": self.symptom_signature,
            "root_cause": self.root_cause,
            "supporting_evidence": self.supporting_evidence_json or [],
            "resolution_runbook_id": self.resolution_runbook_id,
            "remediation_actions": self.remediation_actions_json or [],
            "approval_details": self.approval_details_json or {},
            "outcome": self.outcome,
            "effectiveness_score": round(self.effectiveness_score, 3),
            "recovery_duration_sec": self.recovery_duration_sec,
            "lessons_learned": self.lessons_learned,
            "is_simulated": self.is_simulated,
            "created_at": self.created_at.isoformat() + "Z",
        }


class AuditEvent(db.Model):
    __tablename__ = "audit_events"

    id = db.Column(db.Integer, primary_key=True)
    event_type = db.Column(db.String(64), nullable=False, index=True)
    entity_type = db.Column(db.String(32), nullable=False)
    entity_id = db.Column(db.String(64), nullable=False)
    actor = db.Column(db.String(64), nullable=False, default="it-triage-agent")
    severity = db.Column(db.String(16), nullable=False, default="info")
    summary = db.Column(db.Text, nullable=False)
    details_json = db.Column(db.JSON, nullable=False, default=dict)
    timestamp = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "event_type": self.event_type,
            "entity_type": self.entity_type,
            "entity_id": self.entity_id,
            "actor": self.actor,
            "severity": self.severity,
            "summary": self.summary,
            "details": self.details_json or {},
            "timestamp": self.timestamp.isoformat() + "Z",
        }


class AppUser(db.Model):
    __tablename__ = "app_users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(64), unique=True, nullable=False, index=True)
    display_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(160), nullable=True)
    role = db.Column(db.String(32), nullable=False, default="user", index=True)
    team = db.Column(db.String(64), nullable=False, default="General")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    assignments = db.relationship(
        "DeveloperAssignment", backref="user", lazy="select", cascade="all, delete-orphan"
    )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "username": self.username,
            "display_name": self.display_name,
            "email": self.email,
            "role": self.role,
            "team": self.team,
            "is_active": self.is_active,
            "assigned_services": [
                a.service.slug for a in self.assignments if a.service
            ],
            "created_at": self.created_at.isoformat() + "Z",
        }


class DeveloperAssignment(db.Model):
    __tablename__ = "developer_assignments"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("app_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    username = db.Column(db.String(64), nullable=False, index=True)
    service_id = db.Column(
        db.Integer, db.ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True
    )
    is_primary = db.Column(db.Boolean, nullable=False, default=True)
    on_call = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    service = db.relationship("Service")

    __table_args__ = (
        db.UniqueConstraint("username", "service_id", name="uq_dev_assignment_user_service"),
    )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "username": self.username,
            "service_id": self.service_id,
            "service_slug": self.service.slug if self.service else None,
            "service_name": self.service.name if self.service else None,
            "is_primary": self.is_primary,
            "on_call": self.on_call,
        }


class IncidentUserAssociation(db.Model):
    __tablename__ = "incident_user_associations"

    id = db.Column(db.Integer, primary_key=True)
    incident_id = db.Column(
        db.Integer, db.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    username = db.Column(db.String(64), nullable=False, index=True)
    relationship_type = db.Column(db.String(32), nullable=False, default="reporter")
    reported_summary = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow)

    incident = db.relationship("Incident")

    __table_args__ = (
        db.UniqueConstraint("incident_id", "username", name="uq_incident_user_assoc"),
    )

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "incident_id": self.incident_id,
            "incident_code": self.incident.code if self.incident else None,
            "username": self.username,
            "relationship_type": self.relationship_type,
            "reported_summary": self.reported_summary,
            "created_at": self.created_at.isoformat() + "Z",
        }


class NotificationPreference(db.Model):
    __tablename__ = "notification_preferences"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(64), unique=True, nullable=False, index=True)
    in_app_enabled = db.Column(db.Boolean, nullable=False, default=True)
    browser_push_enabled = db.Column(db.Boolean, nullable=False, default=True)
    email_enabled = db.Column(db.Boolean, nullable=False, default=False)
    email_address = db.Column(db.String(160), nullable=True)
    min_severity = db.Column(db.String(8), nullable=False, default="P4")
    notify_on_investigation = db.Column(db.Boolean, nullable=False, default=True)
    notify_on_remediation = db.Column(db.Boolean, nullable=False, default=True)
    notify_on_resolution = db.Column(db.Boolean, nullable=False, default=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "username": self.username,
            "in_app_enabled": self.in_app_enabled,
            "browser_push_enabled": self.browser_push_enabled,
            "email_enabled": self.email_enabled,
            "email_address": self.email_address,
            "min_severity": self.min_severity,
            "notify_on_investigation": self.notify_on_investigation,
            "notify_on_remediation": self.notify_on_remediation,
            "notify_on_resolution": self.notify_on_resolution,
            "updated_at": self.updated_at.isoformat() + "Z",
        }


class Notification(db.Model):
    __tablename__ = "notifications"

    id = db.Column(db.Integer, primary_key=True)
    recipient_username = db.Column(db.String(64), nullable=False, index=True)
    recipient_role = db.Column(db.String(32), nullable=False, index=True)
    incident_id = db.Column(
        db.Integer, db.ForeignKey("incidents.id", ondelete="CASCADE"), nullable=True, index=True
    )
    incident_code = db.Column(db.String(32), nullable=True, index=True)
    incident_status = db.Column(db.String(32), nullable=True)
    service_slug = db.Column(db.String(64), nullable=True, index=True)
    event_type = db.Column(db.String(64), nullable=False, index=True)
    category = db.Column(db.String(64), nullable=False, default="general")
    priority = db.Column(db.String(16), nullable=False, default="medium")
    severity = db.Column(db.String(8), nullable=False, default="P3")
    title = db.Column(db.String(240), nullable=False)
    message = db.Column(db.Text, nullable=False)
    technical_details_json = db.Column(db.JSON, nullable=False, default=dict)
    dedup_key = db.Column(db.String(200), nullable=False, index=True)
    occurrence_count = db.Column(db.Integer, nullable=False, default=1)
    is_read = db.Column(db.Boolean, nullable=False, default=False, index=True)
    read_at = db.Column(db.DateTime, nullable=True)
    delivery_status = db.Column(db.String(32), nullable=False, default="delivered")
    delivery_channels_json = db.Column(db.JSON, nullable=False, default=dict)
    created_at = db.Column(db.DateTime, nullable=False, default=utcnow, index=True)
    updated_at = db.Column(db.DateTime, nullable=False, default=utcnow, onupdate=utcnow)

    incident = db.relationship("Incident")

    def to_dict(self) -> dict[str, Any]:
        # Double defense-in-depth: never expose technical details on user-role notifications
        tech_details = {} if self.recipient_role == "user" else (self.technical_details_json or {})
        return {
            "id": self.id,
            "recipient_username": self.recipient_username,
            "recipient_role": self.recipient_role,
            "incident_id": self.incident_id,
            "incident_code": self.incident_code,
            "incident_status": self.incident_status,
            "service_slug": self.service_slug,
            "event_type": self.event_type,
            "category": self.category,
            "priority": self.priority,
            "severity": self.severity,
            "title": self.title,
            "message": self.message,
            "technical_details": tech_details,
            "dedup_key": self.dedup_key,
            "occurrence_count": self.occurrence_count,
            "is_read": self.is_read,
            "read_at": (self.read_at.isoformat() + "Z") if self.read_at else None,
            "delivery_status": self.delivery_status,
            "delivery_channels": self.delivery_channels_json or {},
            "link": f"/incidents/{self.incident_id}" if self.incident_id else None,
            "created_at": self.created_at.isoformat() + "Z",
            "updated_at": self.updated_at.isoformat() + "Z",
        }
