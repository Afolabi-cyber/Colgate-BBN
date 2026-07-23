import numpy as np
from PIL import Image

from app import (
    composite_with_bg_waves,
    enhance_image_snapchat_style,
    get_analytics_summary,
    record_capture_event,
)


def test_composite_with_bg_waves_applies_background_masked_center():
    h, w = 80, 80
    # original image: solid blue (BGR)
    img = np.zeros((h, w, 3), dtype=np.uint8)
    img[...] = [200, 50, 30]

    # synthetic mask: center 40x40 is person (255), rest background (0)
    mask = np.zeros((h, w), dtype=np.uint8)
    mask[20:60, 20:60] = 255

    out = composite_with_bg_waves(img, mask=mask)
    assert out.shape == img.shape

    # load bg for comparison
    bg = Image.open("static/assets/bg_waves-2.png").convert("RGB")
    bg = np.array(bg.resize((w, h)))
    bg_bgr = bg[:, :, ::-1]

    # center should equal original image values
    center_mean = out[30, 30].tolist()
    assert center_mean == [200, 50, 30]

    # corner should equal background values (approx)
    corner = out[0, 0]
    bg_corner = bg_bgr[0, 0]
    assert np.allclose(corner, bg_corner, atol=5)


def test_enhance_image_snapchat_style_changes_image():
    img = np.full((80, 80, 3), 80, dtype=np.uint8)
    img[10:70, 10:70] = 110

    result = enhance_image_snapchat_style(img)

    assert result.shape == img.shape
    assert np.any(result != img)


def test_record_capture_event_persists_to_sqlite(tmp_path):
    db_path = tmp_path / "analytics.db"

    event = record_capture_event(
        {
            "photo_id": "test-photo",
            "smile_score": 82,
            "quote": "Pure joy",
            "filter": "vibrant",
            "background": "waves",
            "skin_filter": "smooth",
            "user_name": "Ada",
            "user_id": "session-123",
            "photo_path": "/tmp/test-photo.jpg",
        },
        db_path=str(db_path),
    )

    assert event["photo_id"] == "test-photo"

    summary = get_analytics_summary(db_path=str(db_path))
    assert summary["total_captures"] == 1
    assert summary["average_smile_score"] == 82.0
    assert summary["latest"][0]["photo_id"] == "test-photo"
