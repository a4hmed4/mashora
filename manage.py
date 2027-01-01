#!/usr/bin/env python
"""Monorepo entrypoint for Vercel's Django auto-detection."""
import os
import sys
from pathlib import Path

backend_dir = Path(__file__).resolve().parent / "Backend"
sys.path.insert(0, str(backend_dir))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

from django.core.management import execute_from_command_line  # noqa: E402


if __name__ == "__main__":
    execute_from_command_line(sys.argv)
