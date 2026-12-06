"""Pure domain logic: parse, clean, tracks, correlate, zones, alarms, health, live.

Imports nothing from the app (stdlib, shapely, pyproj only). Never raises on bad data:
counts, repairs or skips. See docs/backend-patterns.md.
"""
