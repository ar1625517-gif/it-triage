"""API integration and end-to-end autonomous lifecycle tests."""

from __future__ import annotations


def test_health_metrics_and_dashboard_overview(client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.get_json()["status"] == "ok"

    prom = client.get("/metrics")
    assert prom.status_code == 200
    assert b"sentinel_service_cpu_percent" in prom.data

    ov = client.get("/api/dashboard/overview")
    assert ov.status_code == 200
    data = ov.get_json()
    kpis = data["kpis"]
    assert kpis["total_services"] == 7
    assert "mttr_seconds" in kpis
    assert "system_health_pct" in kpis
    assert len(data["services"]) == 7


def test_full_end_to_end_pipeline_via_api(client):
    # 1. Trigger a realistic bad deployment 5xx failure without auto-executing
    sim = client.post(
        "/api/simulate/scenario",
        json={"scenario": "bad_deployment_5xx", "auto_pipeline": False},
    )
    assert sim.status_code == 201
    inc_id = sim.get_json()["incident_id"]
    assert inc_id is not None

    # 2. Check topology highlights root cause & downstream
    topo = client.get(f"/api/services/topology?incident_id={inc_id}")
    assert topo.status_code == 200
    nodes = topo.get_json()["nodes"]
    assert any(n["role"] == "root_cause" for n in nodes)

    # 3. Run AI/Deterministic Root-Cause Investigation
    inv = client.post(f"/api/incidents/{inc_id}/investigate")
    assert inv.status_code == 200
    inv_data = inv.get_json()
    rec_rb = inv_data["investigation"]["probable_cause"]["recommended_runbook_id"]
    assert rec_rb in {"RB-007", "RB-006", "RB-001"}

    # 4. Propose Remediation Contract
    rem = client.post(f"/api/incidents/{inc_id}/remediate", json={"runbook_id": "RB-007"})
    assert rem.status_code == 201
    contract = rem.get_json()["contract"]
    assert contract["approval_status"] == "pending"

    # 5. Approve & Execute Contract -> Verify resolution & Incident Memory created
    app_res = client.post(
        f"/api/contracts/{contract['id']}/approve",
        json={"approver": "e2e-sre", "note": "Verified rollback safe"},
    )
    assert app_res.status_code == 200
    app_data = app_res.get_json()
    assert app_data["verified"] is True
    assert app_data["incident"]["status"] == "resolved"
    assert app_data["incident"]["mttr_seconds"] >= 1.0

    # 6. Verify memory search finds the newly learned resolution
    mem = client.get("/api/memory/search?q=Payment+API+5xx+rollback")
    assert mem.status_code == 200
    assert len(mem.get_json()["results"]) >= 1
