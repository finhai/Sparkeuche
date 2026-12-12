"""Mehrfach-Foto-Upload optimiert für mobile Rückkameras über LAN-HTTPS."""

from __future__ import annotations

import streamlit as st


def render_back_camera_uploader(*, key: str = "back_cam", label: str = "Fotos aufnehmen oder auswählen") -> list:
    st.caption("Tipp: Bei langen Kassenbons mehrere leicht überlappende Fotos hochladen (PNG, JPG, WEBP, HEIC).")
    files = st.file_uploader(
        label,
        type=["png", "jpg", "jpeg", "webp", "heic", "heif"],
        accept_multiple_files=True,
        key=key,
    )
    return list(files) if files else []
