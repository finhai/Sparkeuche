"""Hochlast- & Stresstests für SQLite-WAL-Parallelität, LLM-Queue Fair-Queuing, Rate-Limiter und FastAPI-Endpunkte."""

from __future__ import annotations

import os
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

SPARKUECHE_ROOT = Path(__file__).resolve().parents[1]
if str(SPARKUECHE_ROOT) not in sys.path:
    sys.path.insert(0, str(SPARKUECHE_ROOT))

import config  # noqa: E402
from db import governance_repo, inventory_repo, offers_repo  # noqa: E402
from db.connection import init_db, reset_schema_cache  # noqa: E402
from scripts.backup_db import run_backup, verify_backup_restore  # noqa: E402
from server_helpers import SlidingWindowRateLimiter  # noqa: E402
from services.job_progress import JobCancelledError  # noqa: E402
from services.llm_queue import (  # noqa: E402
    LLMOverloadError,
    acquire_llm_slot,
    get_llm_queue_status,
    reset_queue_state_for_tests,
)


class StressConcurrencyTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory(prefix="sparkueche_stress_")
        self.tmp_path = Path(self._tmpdir.name)
        self._orig_data_dir = config.DATA_DIR
        self._orig_icon_dir = config.ICON_DIR
        self._orig_product_dir = config.PRODUCT_IMAGE_DIR
        self._orig_catalog_dir = config.CATALOG_IMAGE_DIR

        data_dir = self.tmp_path / "data"
        config.DATA_DIR = data_dir
        config.ICON_DIR = data_dir / "icons"
        config.PRODUCT_IMAGE_DIR = data_dir / "product_images"
        config.CATALOG_IMAGE_DIR = data_dir / "catalog_images"
        reset_schema_cache()
        reset_queue_state_for_tests()

    def tearDown(self) -> None:
        reset_queue_state_for_tests()
        config.DATA_DIR = self._orig_data_dir
        config.ICON_DIR = self._orig_icon_dir
        config.PRODUCT_IMAGE_DIR = self._orig_product_dir
        config.CATALOG_IMAGE_DIR = self._orig_catalog_dir
        self._tmpdir.cleanup()

    def test_sqlite_wal_high_concurrency_writes_quotas_and_live_backup(self) -> None:
        db_file = self.tmp_path / "stress_wal.db"
        backup_dir = self.tmp_path / "backups"
        init_db(db_file, force=True)

        # Ensure user_id=1 exists for usage_quotas FK under high parallel load
        from db.auth_repo import create_initial_admin

        create_initial_admin("stressadmin", "StressPasswort123!", db_path=db_file)

        orig_quota_env = os.environ.get("SPARKUECHE_QUOTA_SCANS_DAILY")
        os.environ["SPARKUECHE_QUOTA_SCANS_DAILY"] = "40"
        workers = 16
        ops_per_worker = 12
        quota_successes = 0
        quota_rejected = 0
        quota_lock = threading.Lock()
        errors: list[str] = []

        try:
            # Seed offers concurrently in background alongside user mutations
            offers_repo.save_offers(
                [
                    {
                        "store": "Penny",
                        "product": f"Stress Angebot {i}",
                        "price": 1.0 + (i % 5) * 0.25,
                        "unit": "500 g",
                    }
                    for i in range(60)
                ],
                week_key="2026-W50",
                replace_store="Penny",
                prune_weeks=False,
                db_path=db_file,
            )

            def run_worker(worker_idx: int) -> None:
                nonlocal quota_successes, quota_rejected
                try:
                    for step in range(ops_per_worker):
                        item_id = inventory_repo.add_inventory_item(
                            f"Artikel W{worker_idx}-{step}",
                            user_id=1,
                            quantity=2.0,
                            amount="500 g",
                            shelf_life_days=7,
                            db_path=db_file,
                        )
                        inventory_repo.update_inventory_item(
                            item_id,
                            {"quantity": 3.0, "notes": f"tick-{step}"},
                            user_id=1,
                            db_path=db_file,
                        )
                        if step % 3 == 0:
                            inventory_repo.delete_inventory_item(item_id, user_id=1, db_path=db_file)

                        shop_id = offers_repo.add_shopping_item(
                            f"Einkauf W{worker_idx}-{step}",
                            user_id=1,
                            store="Penny",
                            db_path=db_file,
                        )
                        if shop_id is not None:
                            offers_repo.set_shopping_item_checked(shop_id, step % 2 == 0, user_id=1, db_path=db_file)

                        governance_repo.record_audit_event(
                            "stress_tick",
                            actor_user_id=1,
                            actor_label=f"w{worker_idx}",
                            client_ip="192.168.1.10",
                            detail=f"op={step}",
                            db_path=db_file,
                        )
                        try:
                            governance_repo.check_and_consume_quota(
                                1,
                                "scan",
                                day_iso="2026-12-13",
                                db_path=db_file,
                            )
                            with quota_lock:
                                quota_successes += 1
                        except governance_repo.QuotaExceededError:
                            with quota_lock:
                                quota_rejected += 1
                except Exception as exc:  # pragma: no cover - test fails on non-empty errors
                    errors.append(f"worker-{worker_idx}: {type(exc).__name__}: {exc}")

            def run_backup_loop() -> None:
                try:
                    for _ in range(2):
                        archive = run_backup(db_path=db_file, backup_dir=backup_dir, verify=True)
                        info = verify_backup_restore(archive, require_auth_tables=True)
                        if not info.get("ok"):
                            errors.append("backup verify failed")
                except Exception as exc:  # pragma: no cover
                    errors.append(f"backup: {type(exc).__name__}: {exc}")

            t0 = time.monotonic()
            with ThreadPoolExecutor(max_workers=workers + 1) as pool:
                futures = [pool.submit(run_worker, idx) for idx in range(workers)]
                futures.append(pool.submit(run_backup_loop))
                for fut in as_completed(futures):
                    fut.result()
            elapsed = time.monotonic() - t0
        finally:
            if orig_quota_env is None:
                os.environ.pop("SPARKUECHE_QUOTA_SCANS_DAILY", None)
            else:
                os.environ["SPARKUECHE_QUOTA_SCANS_DAILY"] = orig_quota_env

        self.assertEqual(errors, [], f"SQLite WAL concurrency errors: {errors}")
        self.assertEqual(quota_successes, 40)
        self.assertEqual(quota_rejected, workers * ops_per_worker - 40)
        kept_per_worker = ops_per_worker - (ops_per_worker + 2) // 3
        inv = inventory_repo.list_inventory(user_id=1, db_path=db_file)
        self.assertEqual(len(inv), workers * kept_per_worker)
        summary = governance_repo.get_user_quota_summary(1, day_iso="2026-12-13", db_path=db_file)
        self.assertEqual(summary["scan"]["used"], 40)
        self.assertEqual(summary["scan"]["remaining"], 0)
        self.assertLess(elapsed, 20.0)

    def test_llm_queue_fair_queuing_dual_lane_cancellation_and_overload(self) -> None:
        reset_queue_state_for_tests()
        saved_env = {
            k: os.environ.get(k)
            for k in (
                "SPARKUECHE_MAX_LLM_QUEUE",
                "SPARKUECHE_MAX_LLM_PER_USER",
                "SPARKUECHE_LLM_COOLDOWN_S",
                "SPARKUECHE_LLM_QUEUE_WAIT_S",
            )
        }
        os.environ["SPARKUECHE_MAX_LLM_QUEUE"] = "16"
        os.environ["SPARKUECHE_MAX_LLM_PER_USER"] = "3"
        os.environ["SPARKUECHE_LLM_COOLDOWN_S"] = "0.0"
        os.environ["SPARKUECHE_LLM_QUEUE_WAIT_S"] = "15.0"

        try:
            # 1. Verify dual-lane (vram + ram) true parallelism, multi-user fair queuing, and cancellation
            active_hold = threading.Event()
            release_hold = threading.Event()
            cancel_flag = threading.Event()
            served_order: list[tuple[str, str]] = []
            ram_entered = threading.Event()
            overload_hits = 0
            cancelled_hits = 0
            unexpected_errors: list[str] = []
            rec_lock = threading.Lock()

            def holder() -> None:
                with acquire_llm_slot("Wochenplan Seed", "ollama/sparkueche-koch", user_label="flood_user", min_ram_mb=0):
                    active_hold.set()
                    release_hold.wait(timeout=3.0)

            def user_task(user: str, idx: int, *, lane: str = "vram", cancel_me: bool = False) -> None:
                nonlocal overload_hits, cancelled_hits
                try:
                    with acquire_llm_slot(
                        f"Rezept {user}-{idx}",
                        "ollama/sparkueche-koch" if lane == "vram" else "ollama/sparkueche-fast",
                        user_label=user,
                        lane=lane,
                        min_ram_mb=0,
                        cancel_check=cancel_flag.is_set if cancel_me else None,
                    ):
                        if lane == "ram":
                            ram_entered.set()
                        time.sleep(0.01)
                        with rec_lock:
                            served_order.append((lane, user))
                except LLMOverloadError as exc:
                    self.assertEqual(exc.status_code, 429)
                    self.assertGreaterEqual(exc.retry_after, 1)
                    with rec_lock:
                        overload_hits += 1
                except JobCancelledError:
                    with rec_lock:
                        cancelled_hits += 1
                except Exception as exc:  # pragma: no cover
                    unexpected_errors.append(f"{user}-{idx}: {type(exc).__name__}: {exc}")

            t_hold = threading.Thread(target=holder)
            t_hold.start()
            self.assertTrue(active_hold.wait(timeout=2.0))

            # flood_user submits 5 requests while already holding active slot -> max_per_user=3 -> >=3 rejected
            flood_threads = [threading.Thread(target=user_task, args=("flood_user", i)) for i in range(5)]
            # Other users join queue while flood_user holds active slot
            other_threads = [
                threading.Thread(target=user_task, args=("alice", 1)),
                threading.Thread(target=user_task, args=("bob", 1)),
                threading.Thread(target=user_task, args=("carol", 1)),
                threading.Thread(target=user_task, args=("victim", 1), kwargs={"cancel_me": True}),
                # Parallel RAM-offload job must start even while VRAM lane is blocked
                threading.Thread(target=user_task, args=("ram_user", 1), kwargs={"lane": "ram"}),
            ]
            for t in flood_threads:
                t.start()
            time.sleep(0.05)
            for t in other_threads:
                t.start()

            # RAM lane runs independently without waiting on blocked VRAM holder
            self.assertTrue(ram_entered.wait(timeout=2.0))
            cancel_flag.set()
            time.sleep(0.08)

            snap = get_llm_queue_status()
            self.assertTrue(snap["busy"])
            self.assertTrue(snap["fair_queuing"])

            release_hold.set()
            t_hold.join(timeout=3.0)
            for t in flood_threads + other_threads:
                t.join(timeout=5.0)

            self.assertEqual(unexpected_errors, [])
            self.assertGreaterEqual(overload_hits, 3)
            self.assertEqual(cancelled_hits, 1)

            vram_users = [u for ln, u in served_order if ln == "vram"]
            # alice/bob/carol shouldn't be starved behind all of flood_user's queued entries
            self.assertIn("alice", vram_users)
            self.assertIn("bob", vram_users)
            self.assertIn("carol", vram_users)

            end_snap = get_llm_queue_status()
            self.assertFalse(end_snap["busy"])
            self.assertEqual(end_snap["waiting_count"], 0)
            self.assertFalse(end_snap["ram_lane"]["busy"])
            self.assertEqual(end_snap["ram_lane"]["waiting_count"], 0)

            # 2. Global queue-capacity flood across 30 distinct users -> cleanly triggers 429 backpressure without deadlock
            os.environ["SPARKUECHE_MAX_LLM_QUEUE"] = "4"
            os.environ["SPARKUECHE_MAX_LLM_PER_USER"] = "2"
            reset_queue_state_for_tests()

            g_hold_started = threading.Event()
            g_hold_release = threading.Event()
            g_overload = 0
            g_completed = 0
            g_lock = threading.Lock()

            def global_holder() -> None:
                with acquire_llm_slot("Hold", "ollama/sparkueche-koch", user_label="g0", min_ram_mb=0):
                    g_hold_started.set()
                    g_hold_release.wait(timeout=2.0)

            def global_burst(uid: int) -> None:
                nonlocal g_overload, g_completed
                try:
                    with acquire_llm_slot("Burst", "ollama/sparkueche-koch", user_label=f"user-{uid}", min_ram_mb=0):
                        with g_lock:
                            g_completed += 1
                except LLMOverloadError:
                    with g_lock:
                        g_overload += 1

            th = threading.Thread(target=global_holder)
            th.start()
            self.assertTrue(g_hold_started.wait(timeout=2.0))
            with ThreadPoolExecutor(max_workers=24) as pool:
                futs = [pool.submit(global_burst, i) for i in range(24)]
                time.sleep(0.15)
                g_hold_release.set()
                for fut in as_completed(futs):
                    fut.result()
            th.join(timeout=3.0)

            self.assertGreater(g_overload, 0)
            self.assertEqual(g_completed + g_overload, 24)
            final = get_llm_queue_status()
            self.assertFalse(final["busy"])
            self.assertEqual(final["waiting_count"], 0)
        finally:
            for k, old in saved_env.items():
                if old is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = old

    def test_rate_limiter_ip_flood_bounded_memory_and_concurrency(self) -> None:
        limiter = SlidingWindowRateLimiter(max_requests=5, window_seconds=60.0, max_buckets=256)
        errors: list[str] = []

        def spam_ips(tid: int) -> tuple[int, int]:
            ok_cnt = 0
            block_cnt = 0
            try:
                base_ts = 1000.0
                # Hot IP should trigger 429 cleanly
                for n in range(2500):
                    ip = "10.0.0.1" if n % 10 == 0 else f"192.168.{tid}.{n}"
                    allowed, retry = limiter.allow(ip, now=base_ts + (n * 0.001))
                    if allowed:
                        ok_cnt += 1
                    else:
                        self.assertGreaterEqual(retry, 1)
                        block_cnt += 1
            except Exception as exc:  # pragma: no cover
                errors.append(f"tid-{tid}: {exc}")
            return ok_cnt, block_cnt

        t0 = time.monotonic()
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = [fut.result() for fut in [pool.submit(spam_ips, i) for i in range(8)]]
        elapsed = time.monotonic() - t0

        self.assertEqual(errors, [])
        self.assertLessEqual(len(limiter._buckets), 256)
        self.assertLess(elapsed, 2.5)
        total_blocked = sum(b for _, b in results)
        self.assertGreater(total_blocked, 1000)


try:
    from fastapi.testclient import TestClient  # type: ignore[import-not-found]
    import pytest  # type: ignore[import-not-found]
except ImportError:
    TestClient = None  # type: ignore[assignment]
    pytest = None  # type: ignore[assignment]


if TestClient is not None and pytest is not None:

    def test_http_burst_concurrency_inventory_shopping_and_backpressure(
        monkeypatch: "pytest.MonkeyPatch",
        tmp_path: Path,
    ) -> None:
        import server_app
        from db.connection import init_db as _init_db
        from services.local_llm import LocalKitchenClient

        db_file = tmp_path / "http_stress.db"
        data_dir = tmp_path / "data"
        frontend_dir = tmp_path / "frontend_dist"
        frontend_dir.mkdir(parents=True, exist_ok=True)
        (frontend_dir / "index.html").write_text("<!doctype html><html><head></head><body>OK</body></html>", encoding="utf-8")

        reset_schema_cache()
        reset_queue_state_for_tests()
        monkeypatch.setattr(config, "DB_PATH", db_file)
        monkeypatch.setattr(config, "DATA_DIR", data_dir)
        monkeypatch.setattr(server_app, "FRONTEND_DIST", frontend_dir)
        monkeypatch.setenv("SPARKUECHE_INSECURE_HTTP", "1")
        monkeypatch.setattr(server_app._AUTH_LIMITER, "_buckets", {})
        monkeypatch.setattr(server_app._WRITE_LIMITER, "_buckets", {})
        monkeypatch.setattr(server_app._WRITE_LIMITER, "max_requests", 500)
        monkeypatch.setattr(server_app._LLM_USER_LIMITER, "_buckets", {})
        _init_db(db_file, force=True)

        hdr = {"X-Requested-With": "SparKueche"}
        with TestClient(server_app.app, base_url="https://sparkueche.local") as client:
            setup_res = client.post(
                "/api/auth/setup",
                json={"username": "burstuser", "password": "BurstPasswort123!", "displayName": "Burst User"},
                headers=hdr,
            )
            assert setup_res.status_code == 200
            cookies = dict(client.cookies)

            # Burst concurrent inventory creates + reads + shopping toggles + /api/health
            statuses: list[int] = []
            created_ids: list[str] = []
            lock = threading.Lock()

            def fire_crud(i: int) -> None:
                res = client.post(
                    "/api/inventory",
                    json={"name": f"Burst Milch {i}", "quantity": 1, "amount": "1 l", "category": "Kühlung (Milch/Fleisch/Tofu)"},
                    headers=hdr,
                    cookies=cookies,
                )
                with lock:
                    statuses.append(res.status_code)
                    if res.status_code == 200 and isinstance(res.json(), dict) and res.json().get("id"):
                        created_ids.append(str(res.json()["id"]))

                st = client.get("/api/state", cookies=cookies)
                hl = client.get("/api/health")
                with lock:
                    statuses.append(st.status_code)
                    statuses.append(hl.status_code)

            with ThreadPoolExecutor(max_workers=12) as pool:
                for fut in [pool.submit(fire_crud, i) for i in range(36)]:
                    fut.result()

            assert all(code in (200, 201) for code in statuses), f"Unexpected status codes: {statuses}"
            assert len(created_ids) == 36

            # Patch + delete all 36 created items concurrently
            def fire_cleanup(item_id: str) -> int:
                p = client.patch(f"/api/inventory/{item_id}", json={"quantity": 2}, headers=hdr, cookies=cookies)
                d = client.delete(f"/api/inventory/{item_id}", headers=hdr, cookies=cookies)
                return max(p.status_code, d.status_code)

            with ThreadPoolExecutor(max_workers=12) as pool:
                clean_codes = [fut.result() for fut in [pool.submit(fire_cleanup, iid) for iid in created_ids]]
            assert all(code == 200 for code in clean_codes)

            # LLM queue overload HTTP burst must return 200/429/503 cleanly (never 500)
            monkeypatch.setenv("SPARKUECHE_QUOTA_FOLLOWUPS_DAILY", "2")
            monkeypatch.setattr(LocalKitchenClient, "ask_cooking_followup", lambda *_a, **_kw: "Kurzantwort OK")
            with ThreadPoolExecutor(max_workers=8) as pool:
                llm_futs = [
                    pool.submit(
                        client.post,
                        "/api/recipes/followup",
                        json={"recipeContext": "Pasta", "question": f"Frage {n}?"},
                        headers=hdr,
                        cookies=cookies,
                    )
                    for n in range(10)
                ]
                llm_codes = [f.result().status_code for f in llm_futs]
            assert all(c in (200, 429, 503) for c in llm_codes)
            assert 429 in llm_codes


if __name__ == "__main__":
    unittest.main(verbosity=2)
