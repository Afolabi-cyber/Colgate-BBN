"""
Tests for Colgate Smile Meter FastAPI endpoints.

Run with:
    pytest test.py -v
"""

import base64
import os
import pytest
import numpy as np
import cv2

from fastapi.testclient import TestClient
from app import app, UPLOAD_FOLDER, compute_smile_score

# ─── Helpers ─────────────────────────────────────────────────────────────────


def make_base64_image(width: int = 640, height: int = 480, color=(180, 180, 180)) -> str:
    """Return a data-URL for a plain solid-color JPEG (no face)."""
    img = np.full((height, width, 3), color, dtype=np.uint8)
    _, buf = cv2.imencode(".jpg", img)
    return "data:image/jpeg;base64," + base64.b64encode(buf).decode()


BLANK_IMAGE = make_base64_image()


# ─── Fixtures ────────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def client():
    """
    TestClient that persists cookies across requests so the session
    (user_id, attempts, highest_score, last_photo) is maintained.
    """
    with TestClient(app, raise_server_exceptions=True) as c:
        yield c


# ─── GET / ───────────────────────────────────────────────────────────────────


class TestIndexRoute:
    def test_returns_200(self, client):
        r = client.get("/")
        assert r.status_code == 200

    def test_returns_html(self, client):
        r = client.get("/")
        assert "text/html" in r.headers["content-type"]


# ─── GET /api ────────────────────────────────────────────────────────────────


class TestApiRoute:
    def test_returns_200(self, client):
        r = client.get("/api")
        assert r.status_code == 200

    def test_response_has_required_keys(self, client):
        data = client.get("/api").json()
        assert "logo_path" in data
        assert "tooth_path" in data
        assert "session" in data

    def test_session_contains_user_id(self, client):
        data = client.get("/api").json()
        assert "user_id" in data["session"]


# ─── POST /analyze-frame ─────────────────────────────────────────────────────


class TestAnalyzeFrame:
    def test_missing_image_returns_400(self, client):
        r = client.post("/analyze-frame", json={"image": ""})
        assert r.status_code == 400

    def test_invalid_base64_returns_500(self, client):
        r = client.post("/analyze-frame", json={"image": "data:image/jpeg;base64,!!!INVALID!!!"})
        assert r.status_code == 500

    def test_plain_image_no_face_returns_200(self, client):
        r = client.post("/analyze-frame", json={"image": BLANK_IMAGE})
        assert r.status_code == 200

    def test_response_has_required_keys(self, client):
        data = client.post("/analyze-frame", json={"image": BLANK_IMAGE}).json()
        assert "smile_score" in data
        assert "quality_checks" in data
        assert "message" in data
        assert "can_capture" in data

    def test_no_face_detected(self, client):
        data = client.post("/analyze-frame", json={"image": BLANK_IMAGE}).json()
        assert data["quality_checks"]["face_detected"] is False
        assert data["can_capture"] is False

    def test_smile_score_is_integer(self, client):
        data = client.post("/analyze-frame", json={"image": BLANK_IMAGE}).json()
        assert isinstance(data["smile_score"], int)

    def test_smile_score_in_valid_range(self, client):
        data = client.post("/analyze-frame", json={"image": BLANK_IMAGE}).json()
        assert 0 <= data["smile_score"] <= 100

    def test_smile_score_computes_with_mouth_only_landmarks(self):
        landmarks = {
            61: (0.30, 0.50),
            291: (0.70, 0.50),
            13: (0.40, 0.45),
            14: (0.40, 0.55),
        }
        score = compute_smile_score(landmarks, 640, 480)
        assert isinstance(score, int)
        assert 0 <= score <= 100
        assert score > 0

    def test_increments_session_attempts(self, client):
        before = client.get("/stats").json()["attempts"]
        client.post("/analyze-frame", json={"image": BLANK_IMAGE})
        after = client.get("/stats").json()["attempts"]
        assert after == before + 1


# ─── POST /capture-photo ─────────────────────────────────────────────────────


class TestCapturePhoto:
    def test_missing_image_returns_400(self, client):
        r = client.post("/capture-photo", json={"image": ""})
        assert r.status_code == 400

    def test_plain_image_returns_200(self, client):
        r = client.post("/capture-photo", json={"image": BLANK_IMAGE})
        assert r.status_code == 200

    def test_response_has_required_keys(self, client):
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        assert "success" in data
        assert "photo_id" in data
        assert "smile_score" in data
        assert "quote" in data
        assert "message" in data

    def test_success_flag_is_true(self, client):
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        assert data["success"] is True

    def test_photo_id_is_uuid_string(self, client):
        import uuid
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        # Should not raise
        uuid.UUID(data["photo_id"])

    def test_photo_file_created_on_disk(self, client):
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        path = os.path.join(UPLOAD_FOLDER, f"colgate_{data['photo_id']}.jpg")
        assert os.path.exists(path)

    def test_default_filter_and_background(self, client):
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        assert data["filter"] == "none"
        assert data["background"] == "smiles"

    def test_custom_filter_returned(self, client):
        data = client.post(
            "/capture-photo", json={"image": BLANK_IMAGE, "filter": "warm"}
        ).json()
        assert data["filter"] == "warm"

    def test_custom_background_returned(self, client):
        data = client.post(
            "/capture-photo",
            json={"image": BLANK_IMAGE, "background": "nature"},
        ).json()
        assert data["background"] == "nature"

    def test_quote_is_non_empty_string(self, client):
        data = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        assert isinstance(data["quote"], str)
        assert len(data["quote"]) > 0

    def test_increments_session_attempts(self, client):
        before = client.get("/stats").json()["attempts"]
        client.post("/capture-photo", json={"image": BLANK_IMAGE})
        after = client.get("/stats").json()["attempts"]
        assert after == before + 1


# ─── GET /download/{photo_id} ────────────────────────────────────────────────


class TestDownloadPhoto:
    def test_nonexistent_photo_returns_404(self, client):
        r = client.get("/download/00000000-0000-0000-0000-000000000000")
        assert r.status_code == 404

    def test_valid_photo_returns_200(self, client):
        capture = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        r = client.get(f"/download/{capture['photo_id']}")
        assert r.status_code == 200

    def test_valid_photo_content_type_is_jpeg(self, client):
        capture = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        r = client.get(f"/download/{capture['photo_id']}")
        assert r.headers["content-type"] == "image/jpeg"

    def test_valid_photo_response_is_non_empty(self, client):
        capture = client.post("/capture-photo", json={"image": BLANK_IMAGE}).json()
        r = client.get(f"/download/{capture['photo_id']}")
        assert len(r.content) > 0


# ─── GET /stats ──────────────────────────────────────────────────────────────


class TestStats:
    def test_returns_200(self, client):
        r = client.get("/stats")
        assert r.status_code == 200

    def test_response_has_required_keys(self, client):
        data = client.get("/stats").json()
        assert "attempts" in data
        assert "highest_score" in data
        assert "user_id" in data

    def test_attempts_is_non_negative_int(self, client):
        data = client.get("/stats").json()
        assert isinstance(data["attempts"], int)
        assert data["attempts"] >= 0

    def test_highest_score_is_non_negative_int(self, client):
        data = client.get("/stats").json()
        assert isinstance(data["highest_score"], int)
        assert data["highest_score"] >= 0

    def test_user_id_is_non_empty(self, client):
        data = client.get("/stats").json()
        assert isinstance(data["user_id"], str)
        assert len(data["user_id"]) > 0


# ─── GET /last-photo ─────────────────────────────────────────────────────────


class TestLastPhoto:
    def test_no_capture_returns_404(self):
        """Fresh client with no prior captures."""
        with TestClient(app) as fresh_client:
            r = fresh_client.get("/last-photo")
            assert r.status_code == 404

    def test_after_capture_returns_200(self, client):
        client.post("/capture-photo", json={"image": BLANK_IMAGE})
        r = client.get("/last-photo")
        assert r.status_code == 200

    def test_response_has_required_keys(self, client):
        client.post("/capture-photo", json={"image": BLANK_IMAGE})
        data = client.get("/last-photo").json()
        assert "id" in data
        assert "smile_score" in data
        assert "timestamp" in data
        assert "filter" in data
        assert "background" in data
        assert "quote" in data

    def test_last_photo_reflects_most_recent_capture(self, client):
        capture = client.post(
            "/capture-photo",
            json={"image": BLANK_IMAGE, "filter": "vibrant"},
        ).json()
        last = client.get("/last-photo").json()
        assert last["id"] == capture["photo_id"]
        assert last["filter"] == "vibrant"
