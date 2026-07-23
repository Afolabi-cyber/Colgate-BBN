import os, subprocess, sys
from dotenv import load_dotenv

load_dotenv()


def _require_env(name: str) -> str:
    value = os.getenv(name)
    if value is None or value.strip() == "":
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value.strip()


def _require_env_int(name: str) -> int:
    value = _require_env(name)
    try:
        return int(value)
    except ValueError as exc:
        raise RuntimeError(
            f"Environment variable {name} must be an integer: {value}"
        ) from exc


base_dir = os.path.abspath(os.path.dirname(__file__))
log_file = os.path.join(base_dir, "access.log")
log_config = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "default": {
            "format": "%(asctime)s - %(levelname)s - %(name)s - %(message)s",
        },
        "access": {
            "format": "%(asctime)s - %(levelname)s - %(message)s",
        },
    },
    "handlers": {
        "default": {
            "level": "INFO",
            "class": "logging.FileHandler",
            "filename": log_file,
            "formatter": "default",
        },
        "access": {
            "level": "INFO",
            "class": "logging.FileHandler",
            "filename": log_file,
            "formatter": "access",
        },
    },
    "loggers": {
        "uvicorn": {
            "handlers": ["default"],
            "level": "INFO",
        },
        "uvicorn.access": {
            "handlers": ["access"],
            "level": "INFO",
            "propagate": False,
        },
    },
}
base_dir = os.path.abspath(os.path.dirname(__file__))
try:
    venv_path = os.path.join(base_dir, "venv")
    pip_path = os.path.join(venv_path, "Scripts", "pip.exe")
    install = subprocess.run(
        [pip_path, "install", "--quiet", "--no-input", "-r", "requirements.txt"],
        cwd=base_dir,
        capture_output=True,
        text=True,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )

    if install.returncode != 0:
        sys.exit(f"Failed to install requirements:\n{install.stderr}")
    import uvicorn

    uvicorn.run(
        "app:app",
        port=2626,
        log_level="info",
        log_config=log_config,
        host="0.0.0.0",
    )
except Exception as e:
    with open(os.path.join(base_dir, "access.log"), "w") as f:
        f.write(str(e))